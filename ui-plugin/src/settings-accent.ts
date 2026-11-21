import { consoleApiClient } from "@halo-dev/api-client";
import { defineComponent, h, onMounted, onUnmounted, ref } from "vue";

const presets: Record<string, string> = {
  mochi: "#2563eb",
  purple: "#7c3aed",
  forest: "#16a34a",
  rose: "#dc2626",
  wheat: "#c28303",
  sunset: "#ea580c",
  sakura: "#db2777",
};
const groups = new Set(["home", "blog", "post", "header", "footer"]);

export function savedAccent(basic: Record<string, unknown> | undefined): string {
  const preset = basic?.accent_preset;
  if (
    preset === "custom" &&
    typeof basic?.accent_light === "string" &&
    /^#[\da-f]{6}$/i.test(basic.accent_light)
  ) {
    return basic.accent_light;
  }
  return typeof preset === "string" && Object.hasOwn(presets, preset)
    ? presets[preset]
    : presets.mochi;
}

export default defineComponent({
  name: "MochiSettingsAccent",
  props: { group: { type: String, required: true } },
  setup(props) {
    const accent = ref(presets.mochi);
    const controller = new AbortController();

    onMounted(async () => {
      if (!groups.has(props.group)) return;
      try {
        const { data } = await consoleApiClient.theme.theme.fetchThemeJsonConfig(
          { name: "theme-mochi" },
          { signal: controller.signal },
        );
        const config = data as { basic?: Record<string, unknown> };
        if (!controller.signal.aborted) accent.value = savedAccent(config.basic);
      } catch {
        // Cosmetic enhancement only: native settings remain usable with the blue default.
      }
    });
    onUnmounted(() => controller.abort());

    // This is a display component, not a FormKit input: nothing is added to saved data.
    // Both the group and the color are constrained before inserting the scoped CSS rule.
    return () =>
      groups.has(props.group)
        ? h(
            "style",
            { "data-mochi-settings-accent": props.group },
            `form[id="${props.group}"]:has(> .mochi-settings-section) { --color-accent: ${accent.value}; }`,
          )
        : null;
  },
});
