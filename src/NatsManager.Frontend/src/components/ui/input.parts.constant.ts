import * as Kit from "@weft/design-system/kit"

const InputDescriptor = Kit.make({
  name: "Input",
  parts: { root: { states: { disabled: "[data-disabled]", invalid: "[aria-invalid=true]" } } },
  vars: {},
  pseudo: ["hover", "focusVisible"]
})

export type InputParts = Kit.Type<typeof InputDescriptor>
export const InputParts: InputParts = InputDescriptor
