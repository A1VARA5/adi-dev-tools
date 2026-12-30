// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ISemaphore} from "@semaphore-protocol/contracts/interfaces/ISemaphore.sol";

/// @title PostalVote
/// @notice A private vote where the host pays every fee. First everybody joins with their own ballot, which is an
///         address with a little ADI on it. Later they vote with a Semaphore proof that says "I'm one of the people
///         who joined and I haven't voted yet", but not who. Shared postboxes pay for that second step, because
///         paying with your own ballot would show who you are.
contract PostalVote {
    struct Vote {
        address host;
        uint64 joinBy; // voting opens here, or earlier when everybody joined
        uint64 closes;
        uint256 group; // Semaphore's number for the people in this vote
        uint256 postage; // what a postbox gets back for each vote
        uint256 pool;
        string question;
        string[] options;
        address[] boxes;
        bytes joined; // one byte for each ballot, 1 when it joined
        uint256[] members; // what a voter needs to make their proof
        uint256[] counts;
    }
    struct Ballot {
        uint64 vote; // 0 means this address isn't a ballot
        uint32 number; // starts at 1
    }

    struct New {
        string question;
        string[] options;
        uint64 joinBy;
        uint64 closes;
        address[] voters;
        address[] boxes;
        uint256 stamp;
        uint256 postage;
    }

    uint256 public constant MAX_BALLOTS = 200;
    uint256 public constant MAX_BOXES = 16;
    uint256 public constant MAX_OPTIONS = 8;

    ISemaphore public immutable semaphore;
    Vote[] private votes;
    mapping(address => Ballot) private ballots;
    mapping(uint256 vote => mapping(uint256 nullifier => uint256 choice)) public castWith;

    event VoteCreated(uint256 indexed vote, address indexed host, uint256 ballots);
    event Joined(uint256 indexed vote, uint256 number);
    event Cast(uint256 indexed vote, uint256 choice);

    error BadQuestion();
    error BadOptions();
    error BadDate();
    error BadBallots();
    error BadBoxes();
    error BadPostage();
    error BallotTaken(address ballot);
    error StampFailed(address to);
    error NoSuchVote();
    error NotABallot();
    error AlreadyJoined();
    error JoiningIsOver();
    error NotOpenYet();
    error AlreadyCast();
    error Closed();
    error NotClosed();
    error NoSuchOption();
    error WrongVote();

    constructor(ISemaphore s) {
        semaphore = s;
    }

    /// @notice Starts a vote. Every ballot gets `stamp`, every postbox gets `postage` twice, and the contract keeps
    ///         `postage` once for every ballot to fill the postboxes up again.
    /// @dev Sending the same ballots twice always fails, so trying again after a lost answer never pays twice.
    function create(New calldata n) external payable returns (uint256 id) {
        if (bytes(n.question).length == 0 || bytes(n.question).length > 200) revert BadQuestion();
        if (n.options.length < 2 || n.options.length > MAX_OPTIONS) revert BadOptions();
        for (uint256 i; i < n.options.length; i++) if (bytes(n.options[i]).length == 0 || bytes(n.options[i]).length > 80) revert BadOptions();
        if (n.joinBy <= block.timestamp || n.closes <= n.joinBy || n.closes > block.timestamp + 365 days) revert BadDate();
        address[] calldata voters = n.voters;
        address[] calldata boxes = n.boxes;
        if (voters.length < 2 || voters.length > MAX_BALLOTS) revert BadBallots();
        if (boxes.length == 0 || boxes.length > MAX_BOXES) revert BadBoxes();
        uint256 pool = n.postage * voters.length;
        if (n.stamp == 0 || n.postage == 0 || msg.value != n.stamp * voters.length + 2 * n.postage * boxes.length + pool) revert BadPostage();

        votes.push();
        id = votes.length;
        Vote storage v = votes[id - 1];
        (v.host, v.joinBy, v.closes) = (msg.sender, n.joinBy, n.closes);
        (v.group, v.postage, v.pool) = (semaphore.createGroup(address(this), 0), n.postage, pool);
        v.question = n.question;
        for (uint256 i; i < n.options.length; i++) v.options.push(n.options[i]);
        v.boxes = boxes;
        v.joined = new bytes(voters.length);
        v.counts = new uint256[](n.options.length);
        for (uint256 i; i < voters.length; i++) {
            if (ballots[voters[i]].vote != 0) revert BallotTaken(voters[i]);
            ballots[voters[i]] = Ballot(uint64(id), uint32(i + 1));
        }
        emit VoteCreated(id, msg.sender, voters.length);

        for (uint256 i; i < voters.length; i++) pay(voters[i], n.stamp);
        for (uint256 i; i < boxes.length; i++) pay(boxes[i], 2 * n.postage);
    }

    /// @notice Step one. The ballot that sends this puts a new secret's public half on the list.
    function join(uint256 commitment) external {
        Ballot memory b = ballots[msg.sender];
        if (b.vote == 0) revert NotABallot();
        Vote storage v = votes[b.vote - 1];
        if (v.joined[b.number - 1] != 0) revert AlreadyJoined();
        if (block.timestamp >= v.joinBy) revert JoiningIsOver();
        v.joined[b.number - 1] = 0x01;
        v.members.push(commitment);
        semaphore.addMember(v.group, commitment);
        emit Joined(b.vote, b.number);
    }

    /// @notice Step two. Anybody can send this, the proof is what counts. Whoever sends it gets the postage.
    /// @dev Nobody can change the choice on the way, because it's inside the proof.
    function cast(uint256 id, ISemaphore.SemaphoreProof calldata proof) external {
        Vote storage v = find(id);
        if (block.timestamp >= v.closes) revert Closed();
        if (block.timestamp < v.joinBy && v.members.length < v.joined.length) revert NotOpenYet();
        if (proof.scope != id) revert WrongVote();
        if (proof.message == 0 || proof.message > v.options.length) revert NoSuchOption();
        if (castWith[id][proof.nullifier] != 0) revert AlreadyCast();
        castWith[id][proof.nullifier] = proof.message;
        v.counts[proof.message - 1]++;
        uint256 back = v.postage;
        v.pool -= back; // one for each ballot, and a ballot votes at most once
        semaphore.validateProof(v.group, proof);
        emit Cast(id, proof.message);
        // Everybody has the keys of the postboxes, so somebody could make one refuse money or burn gas. The vote counts anyway.
        (bool ok,) = msg.sender.call{value: back, gas: 0}("");
        if (!ok) v.pool += back;
    }

    /// @notice After the vote the host can take back the postage nobody used.
    function reclaim(uint256 id) external {
        Vote storage v = find(id);
        if (block.timestamp < v.closes) revert NotClosed();
        uint256 rest = v.pool;
        v.pool = 0;
        pay(v.host, rest);
    }

    function pay(address to, uint256 amount) private {
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert StampFailed(to);
    }

    function find(uint256 id) private view returns (Vote storage) {
        if (id == 0 || id > votes.length) revert NoSuchVote();
        return votes[id - 1];
    }

    function read(uint256 id) external view returns (Vote memory) {
        return find(id);
    }

    /// @notice What one ballot belongs to. `id` is 0 if it isn't a ballot.
    function ballot(address who) external view returns (uint256 id, uint256 number, Vote memory v) {
        Ballot memory b = ballots[who];
        if (b.vote != 0) (id, number, v) = (b.vote, b.number, votes[b.vote - 1]);
    }
}
