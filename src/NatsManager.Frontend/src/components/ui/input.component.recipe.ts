import * as Recipe from "@weft/design-system/recipe"
import * as Variant from "@weft/design-system/variant"
import { ControlSizeSchema } from "./scales.ts"
import { InputParts } from "./input.parts.constant.ts"
import * as Style from "@weft/design-system/style"
import * as Tokens from "./tokens.ts"

export const InputBaseRecipe = Recipe.make(InputParts)({
  base: {
    root: {
      width: Style.Length.Fill,
      minWidth: Style.Length.Zero,
      fontFamily: Tokens.Font.Body,
      fontSize: Tokens.Text({ value: 2 }),
      color: Tokens.Gray({ value: 12 }),
      background: Tokens.Gray({ value: 1 }),
      borderWidth: Tokens.Stroke.Border,
      borderStyle: Style.BorderStyle.Solid,
      borderColor: Tokens.Gray({ value: 6 }),
      paddingInline: Tokens.Spacing({ value: 3 }),
      transitionDuration: Tokens.Motion.Fast,
      states: {
        hover: { borderColor: Tokens.Gray({ value: 11 }) },
        invalid: { borderColor: Tokens.Danger({ value: 9 }) },
        disabled: { opacity: Style.Opacity({ value: 0.5 }) }
      }
    }
  },
  variants: {
    size: Variant.make(
      ControlSizeSchema,
      {
        1: { root: { height: Tokens.Size.Control1 } },
        2: { root: { height: Tokens.Size.Control2 } }
      },
      { default: "2" }
    )
  }
})
