// Starter envelopes, grouped from the built-in categories (migration 0001). Pure data, no imports.
// keys are category keys. The Budgets page turns them into category ids, and each starter's amount from the suggested budgets.
export const DEFAULT_ENVELOPES: { name: string; keys: string[] }[] = [
  { name: 'Eating out', keys: ['FOOD_AND_DRINK'] },
  { name: 'Groceries', keys: ['GROCERIES'] },
  { name: 'Getting around', keys: ['TRANSPORTATION'] },
  { name: 'Bills & utilities', keys: ['RENT_AND_UTILITIES'] },
  { name: 'Fun & travel', keys: ['ENTERTAINMENT', 'TRAVEL'] },
  { name: 'Shopping & home', keys: ['GENERAL_MERCHANDISE', 'HOME_IMPROVEMENT', 'PERSONAL_CARE'] },
  { name: 'Health', keys: ['MEDICAL'] },
];
