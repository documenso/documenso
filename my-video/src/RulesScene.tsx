import {
  Easing,
  Interactive,
  interpolate,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { colors, fontFamily } from "./theme";

type RulesSceneProps = {
  readonly heading: string;
  readonly ruleOne: string;
  readonly ruleTwo: string;
  readonly ruleThree: string;
  readonly footnote: string;
};

const RulesSceneInner = ({
  heading,
  ruleOne,
  ruleTwo,
  ruleThree,
  footnote,
}: RulesSceneProps) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const rules = [ruleOne, ruleTwo, ruleThree];

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 40,
        fontFamily,
      }}
    >
      <Interactive.Div
        name="Heading"
        style={{
          color: colors.text,
          fontSize: 64,
          fontWeight: 800,
          opacity: interpolate(frame, [0, 0.5 * fps], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          }),
        }}
      >
        {heading}
      </Interactive.Div>

      <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
        {rules.map((rule, index) => {
          const appear = interpolate(
            frame,
            [(0.5 + index * 0.4) * fps, (0.9 + index * 0.4) * fps],
            [0, 1],
            {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
              easing: Easing.bezier(0.16, 1, 0.3, 1),
            },
          );

          return (
            <div
              key={rule}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 26,
                opacity: appear,
                translate: `${(1 - appear) * -40}px 0px`,
              }}
            >
              <div
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: 999,
                  backgroundColor: colors.greenDim,
                  color: colors.green,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 34,
                  fontWeight: 800,
                }}
              >
                ✓
              </div>
              <div style={{ color: colors.text, fontSize: 48 }}>{rule}</div>
            </div>
          );
        })}
      </div>

      <Interactive.Div
        name="Footnote"
        style={{
          color: colors.muted,
          fontSize: 36,
          opacity: interpolate(
            frame,
            [(0.6 + rules.length * 0.4) * fps, (1.1 + rules.length * 0.4) * fps],
            [0, 1],
            { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
          ),
        }}
      >
        {footnote}
      </Interactive.Div>
    </div>
  );
};

export const RulesScene = Interactive.create({
  Component: RulesSceneInner,
  layout: "absolute-fill",
  schema: {
    ...Interactive.backgroundSchema,
    heading: { type: "string", default: "", description: "Heading" },
    ruleOne: { type: "string", default: "", description: "First rule" },
    ruleTwo: { type: "string", default: "", description: "Second rule" },
    ruleThree: { type: "string", default: "", description: "Third rule" },
    footnote: { type: "string", default: "", description: "Footnote" },
  },
});
