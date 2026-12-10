import {
  Easing,
  Interactive,
  interpolate,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { colors, fontFamily } from "./theme";

type TitleSceneProps = {
  readonly eyebrow: string;
  readonly title: string;
  readonly subtitle: string;
};

const TitleSceneInner = ({ eyebrow, title, subtitle }: TitleSceneProps) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 28,
        padding: "0 120px",
        textAlign: "center",
        fontFamily,
      }}
    >
      <Interactive.Div
        name="Eyebrow"
        style={{
          color: colors.accent,
          fontSize: 30,
          fontWeight: 600,
          letterSpacing: 4,
          textTransform: "uppercase",
          opacity: interpolate(frame, [0, 0.5 * fps], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          }),
        }}
      >
        {eyebrow}
      </Interactive.Div>
      <Interactive.Div
        name="Title"
        style={{
          color: colors.text,
          fontSize: 120,
          fontWeight: 800,
          lineHeight: 1.05,
          opacity: interpolate(frame, [0.2 * fps, 0.9 * fps], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          }),
          translate: interpolate(
            frame,
            [0.2 * fps, 0.9 * fps],
            ["0px 40px", "0px 0px"],
            {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
              easing: Easing.bezier(0.16, 1, 0.3, 1),
            },
          ),
        }}
      >
        {title}
      </Interactive.Div>
      <Interactive.Div
        name="Subtitle"
        style={{
          color: colors.muted,
          fontSize: 44,
          lineHeight: 1.3,
          maxWidth: 900,
          textWrap: "balance",
          opacity: interpolate(frame, [0.7 * fps, 1.4 * fps], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          }),
        }}
      >
        {subtitle}
      </Interactive.Div>
    </div>
  );
};

export const TitleScene = Interactive.create({
  Component: TitleSceneInner,
  layout: "absolute-fill",
  schema: {
    ...Interactive.backgroundSchema,
    eyebrow: { type: "string", default: "", description: "Eyebrow" },
    title: { type: "string", default: "", description: "Title" },
    subtitle: { type: "string", default: "", description: "Subtitle" },
  },
});
