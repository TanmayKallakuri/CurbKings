import { LIMITS } from './contracts.ts'
import type { Category, VisionLabel } from './contracts.ts'

const LABELS_BY_CATEGORY: Record<Category, string[]> = {
  furniture: [
    'Furniture', 'Couch', 'Chair', 'Table', 'Desk', 'Shelf', 'Shelving', 'Bookcase',
    'Cabinetry', 'Drawer', 'Chest of drawers', 'Bed', 'Bed frame', 'Mattress', 'Futon',
    'Stool', 'Bench', 'Nightstand', 'Dresser', 'Ottoman',
  ],
  electronics: [
    'Television', 'Computer monitor', 'Laptop', 'Computer', 'Electronic device', 'Speaker',
    'Printer', 'Gadget', 'Audio equipment',
  ],
  kitchen: [
    'Kitchen appliance', 'Home appliance', 'Cookware and bakeware', 'Tableware', 'Dishware',
    'Microwave oven', 'Small appliance', 'Kettle', 'Mug', 'Refrigerator',
  ],
  books: ['Book', 'Publication'],
  clothing: [
    'Clothing', 'Shoe', 'Footwear', 'Jacket', 'Bag', 'Handbag', 'Luggage and bags', 'Backpack',
  ],
  decor: ['Lamp', 'Lighting', 'Light fixture', 'Lampshade', 'Mirror', 'Picture frame', 'Rug', 'Curtain', 'Vase'],
  sports: ['Bicycle', 'Bicycle wheel', 'Sports equipment', 'Skateboard', 'Exercise equipment', 'Ball'],
  kids: ['Toy', 'Stuffed toy', 'Baby products', 'Stroller', 'Baby carriage', 'Infant bed'],
  plants: ['Houseplant', 'Flowerpot'],
  other: [
    'Box', 'Cardboard', 'Basket', 'Plastic', 'Container', 'Storage basket', 'Household supply',
  ],
}

const CATEGORY_BY_LABEL = new Map<string, Category>()
for (const [category, labels] of Object.entries(LABELS_BY_CATEGORY)) {
  for (const label of labels) CATEGORY_BY_LABEL.set(label.toLowerCase(), category as Category)
}

export const LABEL_VOCABULARY: string[] = Object.values(LABELS_BY_CATEGORY).flat()

export function categoryFromLabels(labels: VisionLabel[]): Category | null {
  for (const label of labels) {
    if (label.score < LIMITS.visionMinLabelScore) continue
    const category = CATEGORY_BY_LABEL.get(label.description.toLowerCase())
    if (category) return category
  }
  return null
}
