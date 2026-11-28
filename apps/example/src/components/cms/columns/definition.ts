import { defineComponent, f } from "@bramdenelzen/ded-cms";
import { Columns } from "./component";

export const columns = defineComponent({
  name: "columns",
  label: "Two columns",
  category: "Layout",
  description: "Place components side by side. Stacks on phones.",
  fields: {
    ratio: f.select({
      options: [
        { label: "Equal", value: "equal" },
        { label: "Wide left", value: "wide-left" },
        { label: "Wide right", value: "wide-right" },
      ],
      default: "equal",
    }),
  },
  slots: { left: { label: "Left" }, right: { label: "Right" } },
  allowIn: { root: false },
  render: Columns,
});
