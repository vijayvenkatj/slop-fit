import { foodIcon } from '../foodIcons';

describe('food category icons', () => {
  it('picks a recognisable category for common Indian foods', () => {
    expect(foodIcon('Tandoori chicken (skinless)')).toBe('meat');
    expect(foodIcon('Chicken curry (home style)')).toBe('meat');
    expect(foodIcon('Roti')).toBe('bread');
    expect(foodIcon('Paneer paratha')).toBe('bread');
    expect(foodIcon('Toor dal (raw)')).toBe('dal');
    expect(foodIcon('Steamed rice')).toBe('rice');
    expect(foodIcon('Boiled egg')).toBe('egg');
    expect(foodIcon('Grilled fish')).toBe('fish');
    expect(foodIcon('Curd (dahi)')).toBe('dairy');
    expect(foodIcon('Avvatar Whey Protein Belgian Chocolate')).toBe('scoop');
    expect(foodIcon('Masala chai')).toBe('drink');
    expect(foodIcon('Sunflower oil')).toBe('oil');
    expect(foodIcon('Jaggery (gud)')).toBe('sugar');
    expect(foodIcon('Palak paneer')).toBe('dairy');
  });
});
