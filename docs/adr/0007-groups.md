# 7. Groups share the chat model, and history starts when you join

**Decision.** A group is a conversation with more than two possible members, an optional name and an owner. Any member can add people and rename it. Only the owner can remove others. New members see only what is sent after they join. When the owner leaves, the longest-standing member takes over.

**Why.** Reusing conversations means one membership check protects both kinds. Hiding earlier messages is the safe default: people shared those photos with the members of that moment, not with whoever is added later.

**Cost.** Someone who leaves and returns loses sight of earlier messages. A person cannot refuse being added; they can only leave.

**Revisit** when friend requests exist, so that people can decide who may add them.
