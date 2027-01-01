package chat

// access is what a viewer may do with a conversation.
type access int

const (
	accessNone  access = iota // takes no part in it
	accessRead                // may read
	accessWrite               // may read and send
)

// participation is what the access rules depend on.
type participation struct {
	kind             Kind
	isHost           bool // the viewer hosts the trip
	isMember         bool // the viewer is an approved member
	isRequester      bool // the viewer is the traveler of a request conversation
	requesterPending bool // that traveler's request is still undecided
}

// accessTo is the single authorization rule of chat. It does not cover the
// trip being closed, which ends all access (ErrClosed).
func accessTo(p participation) access {
	switch p.kind {
	case KindCrew:
		if p.isHost || p.isMember {
			return accessWrite
		}
	case KindRequest:
		if p.isHost || p.isRequester {
			if p.requesterPending {
				return accessWrite
			}
			return accessRead
		}
	}
	return accessNone
}
