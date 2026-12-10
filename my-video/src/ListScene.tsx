import {
  Easing,
  Interactive,
  interpolate,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { RichText } from "./RichText";
import { colors, fontFamily } from "./theme";

type ListSceneProps = {
  readonly section: string;
  readonly heading: string;
  readonly numbered: boolean;
  readonly itemOneTitle: string;
  readonly itemOneDetail: string;
  readonly itemTwoTitle: string;
  readonly itemTwoDetail: string;
  readonly itemThreeTitle: string;
  readonly itemThreeDetail: string;
  readonly footnote: string;
};

const clamp = {
  extrapolateLeft: "clamp",
  extrapolateRight: "clamp",
} as const;

const ListSceneInner = ({
  section,
  heading,
  numbered,
  itemOneTitle,
  itemOneDetail,
  itemTwoTitle,
  itemTwoDetail,
  itemThreeTitle,
  itemThreeDetail,
  footnote,
}: ListSceneProps) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const items = [
    { title: itemOneTitle, detail: itemOneDetail },
    { title: itemTwoTitle, detail: itemTwoDetail },
    { title: itemThreeTitle, detail: itemThreeDetail },
  ].filter((item) => item.title !== "");

  const fadeIn = (start: number) =>
    interpolate(frame, [start * fps, (start + 0.5) * fps], [0, 1], clamp);

  // Each item gets about a second on its own before the next appears, so the
  // viewer can read along instead of facing the whole list at once.
  const itemStart = (index: number) => 0.6 + index * 0.9;
  const footnoteStart = itemStart(items.length) + 0.2;

  return (
    <div
      style={{
        width: 1080,
        display: "flex",
        flexDirection: "column",
        fontFamily,
      }}
    >
      <Interactive.Div
        name="Section"
        style={{
          color: colors.accent,
          fontSize: 20,
          fontWeight: 700,
          letterSpacing: 1.5,
          textTransform: "uppercase",
          opacity: fadeIn(0),
        }}
      >
        {section}
      </Interactive.Div>
      <Interactive.Div
        name="Heading"
        style={{
          color: colors.text,
          fontSize: 46,
          fontWeight: 800,
          lineHeight: 1.15,
          marginTop: 14,
          opacity: fadeIn(0.15),
        }}
      >
        {heading}
      </Interactive.Div>

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 18,
          marginTop: 36,
        }}
      >
        {items.map((item, index) => {
          const appear = interpolate(
            frame,
            [itemStart(index) * fps, (itemStart(index) + 0.5) * fps],
            [0, 1],
            { ...clamp, easing: Easing.bezier(0.16, 1, 0.3, 1) },
          );

          return (
            <div
              key={index}
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: 24,
                padding: "20px 28px",
                borderRadius: 14,
                backgroundColor: colors.panel,
                border: `1px solid ${colors.line}`,
                opacity: appear,
                translate: `${(1 - appear) * 24}px 0px`,
              }}
            >
              <div
                style={{
                  flexShrink: 0,
                  width: 44,
                  height: 44,
                  borderRadius: 999,
                  backgroundColor: colors.brand,
                  color: colors.text,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 22,
                  fontWeight: 800,
                }}
              >
                {numbered ? index + 1 : "✓"}
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <div
                  style={{
                    color: colors.text,
                    fontSize: 30,
                    fontWeight: 700,
                    lineHeight: 1.25,
                  }}
                >
                  <RichText text={item.title} />
                </div>
                {item.detail === "" ? null : (
                  <div
                    style={{
                      color: colors.muted,
                      fontSize: 24,
                      lineHeight: 1.4,
                      textWrap: "pretty",
                    }}
                  >
                    <RichText text={item.detail} />
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {footnote === "" ? null : (
        <Interactive.Div
          name="Footnote"
          style={{
            marginTop: 26,
            padding: "16px 24px",
            borderRadius: 12,
            backgroundColor: colors.calloutBackground,
            borderLeft: `5px solid ${colors.highlight}`,
            color: colors.text,
            fontSize: 23,
            lineHeight: 1.4,
            textWrap: "pretty",
            opacity: fadeIn(footnoteStart),
          }}
        >
          <RichText text={footnote} />
        </Interactive.Div>
      )}
    </div>
  );
};

const text = (description: string) =>
  ({ type: "string", default: "", description }) as const;

export const ListScene = Interactive.create({
  Component: ListSceneInner,
  layout: "absolute-fill",
  schema: {
    ...Interactive.backgroundSchema,
    section: text("Section label"),
    heading: text("Heading"),
    numbered: {
      type: "boolean",
      default: false,
      description: "Number the items instead of ticking them",
    },
    itemOneTitle: text("Item 1"),
    itemOneDetail: text("Item 1 detail"),
    itemTwoTitle: text("Item 2"),
    itemTwoDetail: text("Item 2 detail"),
    itemThreeTitle: text("Item 3 (empty hides it)"),
    itemThreeDetail: text("Item 3 detail"),
    footnote: text("Footnote (empty hides it)"),
  },
});
