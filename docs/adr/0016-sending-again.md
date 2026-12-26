# 16. Sending again after a lost answer

**Problem.** When the connection breaks while sending, the app cannot know whether the message arrived. Nothing can remove that doubt, so trying again must be safe instead.

**Decision.** Every message has an ID chosen by the app (`clientId`), and the database accepts each one once per sender. The app keeps the ID with the unsent text, on the device, until it knows what became of the message. Then:

| What the app finds                                         | What happens                                                                               |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| The message shows up in the chat, and the box is as it was | The box is emptied                                                                         |
| Sent again without changes                                 | The server answers with the existing message                                               |
| Sent again with other text                                 | The server answers 409, and the app edits the existing message                             |
| Sent again with other photos, reply or saving permission   | The server answers 409. The app shows what was sent, keeps the box, and the person decides |
| The box was emptied first                                  | What is written next is a new message                                                      |

**Why the server does not simply take the latest version.** Requests can overtake each other. A delayed first try would undo the correction. An edit is a separate, later step, so it cannot.

**Why not a new ID for changed content.** If the first try had arrived, both versions would be in the chat.

**Why not a lock.** There is nothing to take turns for: the unique ID already decides between copies that arrive at the same time.

**Cost.** Others can briefly see the first version, and the message then says "Edited". If the same message was also edited on another device in the meantime, the text of the one sending again wins.
