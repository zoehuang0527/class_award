export const pets = [
  { id: 'fox', name: '小狐狸' },
  { id: 'owl', name: '貓頭鷹' },
  { id: 'dragon', name: '小飛龍' }
];

export const petStages = [
  { name: '寶寶' },
  { name: '幼年', threshold: 'juvenile' },
  { name: '成熟', threshold: 'adult' },
  { name: '守護者', threshold: 'guardian' }
];

export function petById(id) {
  return pets.find(pet => pet.id === id) ?? pets[0];
}

export function petStage(points, growth) {
  return petStages.findLastIndex(stage => !stage.threshold || points >= growth[stage.threshold]);
}
