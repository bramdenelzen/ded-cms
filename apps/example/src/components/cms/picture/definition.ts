import { defineComponent, f } from "@bramdenelzen/ded-cms";
import { Picture } from "./component";

export const picture = defineComponent({
  name: "picture",
  label: "Image",
  category: "Content",
  description: "One image with an optional caption.",
  fields: {
    image: f.image({ required: true }),
    caption: f.text(),
    rounded: f.boolean({ default: true }),
  },
  render: Picture,
});
