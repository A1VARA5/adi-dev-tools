// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title PostalVote
/// @notice Every ballot is a fresh address with a little ADI on it for the fee. Whoever holds its key votes once.
///         The voter needs no wallet and no ADI, and there's no server in between.
contract PostalVote {
    struct Vote {
        address host;
        uint64 closes;
        string question;
        string[] options;
        bytes papers; // one byte for each ballot: 0 isn't back yet, 1 is the first option
    }
    struct Ballot {
        uint64 vote; // 0 means this address isn't a ballot
        uint32 number; // starts at 1
    }

    uint256 public constant MAX_BALLOTS = 200;
    uint256 public constant MAX_OPTIONS = 8;

    Vote[] private votes;
    mapping(address => Ballot) private ballots;

    event VoteCreated(uint256 indexed vote, address indexed host, uint256 ballots);
    event Cast(uint256 indexed vote, uint256 number, uint256 choice);

    error BadQuestion();
    error BadOptions();
    error BadDate();
    error BadBallots();
    error BadPostage();
    error BallotTaken(address ballot);
    error StampFailed(address ballot);
    error NoSuchVote();
    error NotABallot();
    error AlreadyCast();
    error Closed();
    error NoSuchOption();

    /// @notice Starts a vote and splits what you send evenly over the ballots, that's their postage.
    /// @dev Sending the same ballots twice always fails, so trying again after a lost answer never pays twice.
    function create(string calldata question, string[] calldata options, uint64 closes, address[] calldata voters) external payable returns (uint256 id) {
        if (bytes(question).length == 0 || bytes(question).length > 200) revert BadQuestion();
        if (options.length < 2 || options.length > MAX_OPTIONS) revert BadOptions();
        for (uint256 i; i < options.length; i++) if (bytes(options[i]).length == 0 || bytes(options[i]).length > 80) revert BadOptions();
        if (closes <= block.timestamp || closes > block.timestamp + 365 days) revert BadDate();
        if (voters.length == 0 || voters.length > MAX_BALLOTS) revert BadBallots();
        if (msg.value == 0 || msg.value % voters.length != 0) revert BadPostage();

        votes.push(Vote(msg.sender, closes, question, options, new bytes(voters.length)));
        id = votes.length;
        for (uint256 i; i < voters.length; i++) {
            if (ballots[voters[i]].vote != 0) revert BallotTaken(voters[i]);
            ballots[voters[i]] = Ballot(uint64(id), uint32(i + 1));
        }
        emit VoteCreated(id, msg.sender, voters.length);

        uint256 stamp = msg.value / voters.length;
        for (uint256 i; i < voters.length; i++) {
            (bool ok,) = voters[i].call{value: stamp}("");
            if (!ok) revert StampFailed(voters[i]);
        }
    }

    /// @notice Votes with the ballot that sends this. The first option is 1.
    function cast(uint256 choice) external {
        Ballot memory b = ballots[msg.sender];
        if (b.vote == 0) revert NotABallot();
        Vote storage v = votes[b.vote - 1];
        if (block.timestamp >= v.closes) revert Closed();
        if (v.papers[b.number - 1] != 0) revert AlreadyCast();
        if (choice == 0 || choice > v.options.length) revert NoSuchOption();
        v.papers[b.number - 1] = bytes1(uint8(choice));
        emit Cast(b.vote, b.number, choice);
    }

    /// @notice The whole vote. Count the papers yourself, that's the result.
    function read(uint256 id) public view returns (Vote memory) {
        if (id == 0 || id > votes.length) revert NoSuchVote();
        return votes[id - 1];
    }

    /// @notice What one ballot belongs to. `id` is 0 if it isn't a ballot.
    function ballot(address who) external view returns (uint256 id, uint256 number, Vote memory v) {
        Ballot memory b = ballots[who];
        if (b.vote != 0) (id, number, v) = (b.vote, b.number, votes[b.vote - 1]);
    }

    /// @notice The votes for each option, for contracts that want to act on the result.
    function counts(uint256 id) external view returns (uint256[] memory out) {
        Vote memory v = read(id);
        out = new uint256[](v.options.length);
        for (uint256 i; i < v.papers.length; i++) if (v.papers[i] != 0) out[uint8(v.papers[i]) - 1]++;
    }
}
