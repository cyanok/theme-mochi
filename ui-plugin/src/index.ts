import { definePlugin } from "@halo-dev/ui-shared";

import "./console-settings.css";
import SettingsAccent from "./settings-accent";

export default definePlugin({
  components: { MochiSettingsAccent: SettingsAccent },
});
