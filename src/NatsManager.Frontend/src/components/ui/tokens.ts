import * as TokenColor from "@weft/design-system/token-color"
import * as TokenDuration from "@weft/design-system/token-duration"
import * as TokenFont from "@weft/design-system/token-font"
import * as TokenLength from "@weft/design-system/token-length"
import * as TokenShadow from "@weft/design-system/token-shadow"
import * as TokenWeight from "@weft/design-system/token-weight"

export const Gray = TokenColor.make("gray", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
export const Accent = TokenColor.make("accent", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, "contrast"])
export const Danger = TokenColor.make("danger", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, "contrast"])
export const Blue = TokenColor.make("blue", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, "contrast"])
export const Green = TokenColor.make("green", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, "contrast"])
export const Amber = TokenColor.make("amber", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, "contrast"])
export const Rose = TokenColor.make("rose", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, "contrast"])
export const BlackA = TokenColor.make("black-a", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])

export const Spacing = TokenLength.make("spacing", [1, 2, 3, 4, 6, 8, 12])
export const Size = TokenLength.make("size", [
  "control1",
  "control2",
  "avatar1",
  "avatar2",
  "avatar3",
  "header",
  "sidebar",
  "panel",
  "content",
  "column",
  "check",
  "switchWidth",
  "switchHeight",
  "switchThumb",
  "sliderTrack",
  "sliderThumb",
  "field",
  "popup",
  "dialog",
  "drawer",
  "tooltip"
])
export const Radius = TokenLength.make("radius", ["control", "check", "avatarSquare", "container", "full"])
export const Stroke = TokenLength.make("stroke", ["border", "focus", "focusOffset"])
export const Text = TokenLength.make("text", [1, 2, 3, 4, 5, 6, "code"])
export const Font = TokenFont.make("font", ["body", "mono"])
export const Weight = TokenWeight.make("weight", ["regular", "medium", "semibold"])
export const Shadow = TokenShadow.make("shadow", ["control", "overlay"])
export const Motion = TokenDuration.make("motion", ["fast"])

export const Tokens = {
  Gray,
  Accent,
  Danger,
  Blue,
  Green,
  Amber,
  Rose,
  BlackA,
  Spacing,
  Size,
  Radius,
  Stroke,
  Text,
  Font,
  Weight,
  Shadow,
  Motion
}
