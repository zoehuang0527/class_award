export const pets = [
  { id: 'fox', name: '小狐狸' },
  { id: 'owl', name: '貓頭鷹' },
  { id: 'dragon', name: '小飛龍' }
];

export const petStages = [
  { name: '寶寶', min: null },
  { name: '幼年', min: 10 },
  { name: '成熟', min: 20 },
  { name: '守護者', min: 30 }
];

export function petById(id) {
  return pets.find(pet => pet.id === id) ?? pets[0];
}

export function petStage(points) {
  return petStages.findLastIndex(stage => stage.min === null || points >= stage.min);
}
