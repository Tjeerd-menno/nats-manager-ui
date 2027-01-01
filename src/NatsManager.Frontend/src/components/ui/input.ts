import type * as Recipe from "@weft/design-system/recipe"
import { getRecipeClasses } from "@weft/engine-html-css/classes"
import { Input as KitInput, type InputElement } from "effect/ui/kit/Input"
import { Html } from "effect/ui/html"
import { InputWebRecipe } from "./input.component.recipe.web.ts"

export type InputProps = Recipe.Props<typeof InputWebRecipe>

export const Input = <Msg, R = never>(
  h: { readonly input: InputElement<Msg> },
  options: InputProps & {
    readonly value: string
    readonly onUpdate?: ((event: { readonly value: string }) => NoInfer<Msg> | undefined) | undefined
    readonly disabled?: boolean | undefined
    readonly placeholder?: string | undefined
    readonly label?: string | undefined
    readonly element?: InputElement<Msg, R> | undefined
    readonly class?: string | undefined
  }
): InputElement<Msg, R> =>
  KitInput<Msg, R>(h, {
    element: options.element,
    props: { value: options.value, disabled: options.disabled },
    onUpdate: options.onUpdate
  })
    .class(Html.classNames(getRecipeClasses({ recipe: InputWebRecipe, props: options }).root, options.class))
    .attr("placeholder", options.placeholder)
    .attr("aria-label", options.label)
