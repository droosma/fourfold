# Handoff

State on 2026-12-29: the repository and the factory are set up. No code, no plan
and no work items yet. The factory loop is off.

## Next steps

1. Agree on the theme and the name with the owner.
2. Make the clickable design of the table on a phone ([DESIGN.md](DESIGN.md),
   section 4) and let the owner try it. **Stop and ask** whether to go on.
3. Then settle the numbers and the card list of the first version, and plan the
   work.

## Known from the discussion

- The size is a rough guess: 3 to 5 times the work of the last card game mode in
  Milestones, for a full set of cards. Drawings for each species and balancing
  come on top.
- The hard parts are, in this order: the table on a phone, the number of
  different cards and scoring rules, a bot that weighs long-term combinations,
  and the drawings.
- A project of its own needs accounts, friends and invites of its own, or a way to
  share those of Milestones.

## Factory

- `[verify]` in `factory.toml` has no steps yet, so no task can finish: set them,
  and add CI, with the first task that brings code.
- `[changes] approval` is `required`: the owner approves each merge. Only the
  owner can change that.
