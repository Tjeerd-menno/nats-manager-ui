import * as WeftConfig from "@weft/cli/weft-config"

export default WeftConfig.make({
  paths: { ui: "src/components/ui", themes: "src" },
  platforms: ["web"]
})
