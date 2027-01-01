import * as Web from "@weft/engine-html-css/web"
import * as Recipe from "@weft/design-system/recipe"
import * as Tokens from "./tokens.ts"
import { ButtonBaseRecipe } from "./button.component.recipe.ts"

export const ButtonWebRecipe = Recipe.makeOverride(
  ButtonBaseRecipe,
  Web.Target
)({
  base: {
    root: {
      boxSizing: Web.BoxSizing.BorderBox,
      borderRadius: Tokens.Radius.Control,
      boxShadow: Tokens.Shadow.Control,
      cursor: Web.Cursor.Pointer,
      transitionProperty: Web.TransitionProperty({ value: ["background-color", "color", "border-color"] }),
      states: {
        disabled: { cursor: Web.Cursor.NotAllowed },
        focusVisible: {
          outlineStyle: Web.OutlineStyle.Solid,
          outlineWidth: Tokens.Stroke.Focus,
          outlineOffset: Tokens.Stroke.FocusOffset,
          outlineColor: Tokens.Accent({ value: 8 })
        }
      }
    }
  },
  variants: { tone: { ghost: { root: { boxShadow: Web.BoxShadow.None } } } }
})
