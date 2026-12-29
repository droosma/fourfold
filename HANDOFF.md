# Handoff

State on 2026-12-29: the repository and the factory are set up. The theme is
chosen and the first clickable phone design is ready for the owner to try. No
product code, no plan and no work items yet. The factory loop is off.

## Next steps

1. The owner approved the clickable phone design on 2026-12-29 and said to go on.
   Settle the rules, the numbers and the card list of the first version with the
   owner, one question at a time. Record each answer in [DESIGN.md](DESIGN.md).
   The proposal is in [docs/rules.md](docs/rules.md) and waits for the owner.
2. Agree on the name with the owner.
3. Then write the plan and show it to the owner for approval.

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
- The owner said on 2026-12-29 that the Chief of Staff merges, not the owner.
  `[changes] approval` is still `required`: the Chief of Staff gives that approval,
  after the review and the checks. Only the owner can change the setting.
