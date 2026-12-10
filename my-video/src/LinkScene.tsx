import {
  Easing,
  Interactive,
  interpolate,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { colors, fontFamily } from "./theme";

type LinkSceneProps = {
  readonly heading: string;
  readonly caption: string;
  readonly groupId: string;
  readonly value: string;
};

const pages = ["Page 1", "Page 2", "Page 4"];

const LinkSceneInner = ({ heading, caption, groupId, value }: LinkSceneProps) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const typingStart = 1.4 * fps;
  const typedCharacters = Math.floor(
    interpolate(frame, [typingStart, typingStart + 1.2 * fps], [0, value.length], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    }),
  );
  const typed = value.slice(0, typedCharacters);
  const isFilled = typedCharacters === value.length;

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 44,
        fontFamily,
      }}
    >
      <Interactive.Div
        name="Heading"
        style={{
          color: colors.text,
          fontSize: 48,
          fontWeight: 800,
          opacity: interpolate(frame, [0, 0.5 * fps], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          }),
        }}
      >
        {heading}
      </Interactive.Div>

      <div style={{ display: "flex", gap: 48 }}>
        {pages.map((page, index) => {
          const appear = interpolate(
            frame,
            [0.3 * fps + index * 4, 0.8 * fps + index * 4],
            [0, 1],
            {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
              easing: Easing.bezier(0.16, 1, 0.3, 1),
            },
          );
          const isTypingHere = index === 0;
          const shownText = isTypingHere || isFilled ? typed : "";
          const fillFlash = interpolate(
            frame,
            [typingStart + 1.2 * fps, typingStart + 1.6 * fps],
            [0, 1],
            { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
          );

          return (
            <div
              key={page}
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 12,
                opacity: appear,
                translate: `0px ${(1 - appear) * 30}px`,
              }}
            >
              <div style={{ color: colors.muted, fontSize: 26 }}>{page}</div>
              <div
                style={{
                  width: 320,
                  height: 92,
                  borderRadius: 10,
                  border: `4px solid ${colors.brandBorder}`,
                  backgroundColor:
                    fillFlash === 0
                      ? colors.panel
                      : `rgba(162, 231, 113, ${0.28 * fillFlash})`,
                  display: "flex",
                  alignItems: "center",
                  padding: "0 24px",
                  color: shownText ? colors.text : colors.muted,
                  fontSize: 34,
                  whiteSpace: "nowrap",
                }}
              >
                {shownText || "Company name"}
              </div>
            </div>
          );
        })}
      </div>

      <Interactive.Div
        name="Group ID chip"
        style={{
          color: colors.text,
          backgroundColor: colors.brand,
          borderRadius: 999,
          padding: "12px 30px",
          fontSize: 34,
          fontWeight: 700,
          opacity: interpolate(frame, [0.9 * fps, 1.3 * fps], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          }),
        }}
      >
        Group ID: {groupId}
      </Interactive.Div>

      <Interactive.Div
        name="Caption"
        style={{
          color: colors.muted,
          fontSize: 32,
          lineHeight: 1.35,
          maxWidth: 960,
          textAlign: "center",
          textWrap: "balance",
          opacity: interpolate(
            frame,
            [typingStart + 1.4 * fps, typingStart + 2 * fps],
            [0, 1],
            { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
          ),
        }}
      >
        {caption}
      </Interactive.Div>
    </div>
  );
};

export const LinkScene = Interactive.create({
  Component: LinkSceneInner,
  layout: "absolute-fill",
  schema: {
    ...Interactive.backgroundSchema,
    heading: { type: "string", default: "", description: "Heading" },
    caption: { type: "string", default: "", description: "Caption" },
    groupId: { type: "string", default: "", description: "Group ID" },
    value: { type: "string", default: "", description: "Typed value" },
  },
});
