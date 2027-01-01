import * as Web from "@weft/engine-html-css/web"
import * as Recipe from "@weft/design-system/recipe"
import * as Tokens from "./tokens.ts"
import { InputBaseRecipe } from "./input.component.recipe.ts"

export const InputWebRecipe = Recipe.makeOverride(
  InputBaseRecipe,
  Web.Target
)({
  base: {
    root: {
      boxSizing: Web.BoxSizing.BorderBox,
      borderRadius: Tokens.Radius.Control,
      transitionProperty: Web.TransitionProperty({ value: ["border-color", "box-shadow"] }),
      states: {
        focusVisible: {
          outlineStyle: Web.OutlineStyle.Solid,
          outlineWidth: Tokens.Stroke.Focus,
          outlineOffset: Tokens.Stroke.FocusOffset,
          outlineColor: Tokens.Accent({ value: 8 })
        },
        disabled: { cursor: Web.Cursor.NotAllowed }
      }
    }
  }
})
