import {
  Easing,
  Img,
  Interactive,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { RichText } from "./RichText";
import { colors, fontFamily } from "./theme";

type Box = {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
};

type StepSceneProps = {
  readonly section: string;
  readonly heading: string;
  readonly body: string;
  readonly image: string;
  readonly imageAspect: number;
  readonly focusX: number;
  readonly focusY: number;
  readonly zoom: number;
  readonly highlightOneX: number;
  readonly highlightOneY: number;
  readonly highlightOneWidth: number;
  readonly highlightOneHeight: number;
  readonly highlightTwoX: number;
  readonly highlightTwoY: number;
  readonly highlightTwoWidth: number;
  readonly highlightTwoHeight: number;
};

const clamp = {
  extrapolateLeft: "clamp",
  extrapolateRight: "clamp",
} as const;

const HIGHLIGHT_PADDING = 6;

const StepSceneInner = ({
  section,
  heading,
  body,
  image,
  imageAspect,
  focusX,
  focusY,
  zoom,
  highlightOneX,
  highlightOneY,
  highlightOneWidth,
  highlightOneHeight,
  highlightTwoX,
  highlightTwoY,
  highlightTwoWidth,
  highlightTwoHeight,
}: StepSceneProps) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const frameWidth = Math.min(720, 640 * imageAspect);
  const frameHeight = frameWidth / imageAspect;

  // The whole screenshot shows first so the viewer sees where on the page the
  // step happens, then it zooms in far enough for the settings to be readable.
  const progress = interpolate(frame, [1.2 * fps, 3.2 * fps], [0, 1], {
    ...clamp,
    easing: Easing.bezier(0.65, 0, 0.35, 1),
  });
  const scale = 1 + (zoom - 1) * progress;
  // Keep the zoomed view inside the screenshot so no empty edge shows.
  const edge = 1 / (2 * zoom);
  const centerX =
    0.5 + (Math.min(Math.max(focusX, edge), 1 - edge) - 0.5) * progress;
  const centerY =
    0.5 + (Math.min(Math.max(focusY, edge), 1 - edge) - 0.5) * progress;
  const offsetX = frameWidth / 2 - centerX * frameWidth * scale;
  const offsetY = frameHeight / 2 - centerY * frameHeight * scale;

  const highlights: Box[] = [
    {
      x: highlightOneX,
      y: highlightOneY,
      w: highlightOneWidth,
      h: highlightOneHeight,
    },
    {
      x: highlightTwoX,
      y: highlightTwoY,
      w: highlightTwoWidth,
      h: highlightTwoHeight,
    },
  ];

  const fadeIn = (start: number) =>
    interpolate(frame, [start * fps, (start + 0.5) * fps], [0, 1], clamp);

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 48,
        padding: "0 56px",
        fontFamily,
      }}
    >
      <div style={{ width: 400, display: "flex", flexDirection: "column" }}>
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
            fontSize: 40,
            fontWeight: 800,
            lineHeight: 1.15,
            marginTop: 14,
            textWrap: "balance",
            opacity: fadeIn(0.15),
          }}
        >
          {heading}
        </Interactive.Div>
        <Interactive.Div
          name="Body"
          style={{
            color: colors.muted,
            fontSize: 24,
            lineHeight: 1.5,
            marginTop: 22,
            textWrap: "pretty",
            opacity: fadeIn(0.4),
          }}
        >
          <RichText text={body} />
        </Interactive.Div>
      </div>

      <div
        style={{
          position: "relative",
          width: frameWidth,
          height: frameHeight,
          borderRadius: 16,
          overflow: "hidden",
          backgroundColor: colors.panel,
          border: `1px solid ${colors.line}`,
          boxShadow: "0 18px 50px rgba(24, 32, 27, 0.14)",
          opacity: fadeIn(0.3),
        }}
      >
        <Img
          name="Screenshot"
          src={staticFile(image)}
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: frameWidth,
            height: frameHeight,
            transformOrigin: "0 0",
            translate: `${offsetX}px ${offsetY}px`,
            scale: String(scale),
          }}
        />
        {highlights.map((box, index) => {
          if (box.w <= 0 || box.h <= 0) {
            return null;
          }

          const start = (3.2 + index * 0.4) * fps;
          const appear = interpolate(frame, [start, start + 0.4 * fps], [0, 1], {
            ...clamp,
            easing: Easing.bezier(0.16, 1, 0.3, 1),
          });

          return (
            <div
              key={index}
              style={{
                position: "absolute",
                left: offsetX + box.x * frameWidth * scale - HIGHLIGHT_PADDING,
                top: offsetY + box.y * frameHeight * scale - HIGHLIGHT_PADDING,
                width: box.w * frameWidth * scale + HIGHLIGHT_PADDING * 2,
                height: box.h * frameHeight * scale + HIGHLIGHT_PADDING * 2,
                borderRadius: 10,
                border: `4px solid ${colors.highlight}`,
                boxShadow: `0 0 0 8px ${colors.highlightGlow}`,
                opacity: appear,
                scale: String(1.12 - 0.12 * appear),
              }}
            />
          );
        })}
      </div>
    </div>
  );
};

const position = (description: string, defaultValue: number) =>
  ({
    type: "number",
    default: defaultValue,
    min: 0,
    max: 1,
    step: 0.001,
    description,
    hiddenFromList: false,
  }) as const;

export const StepScene = Interactive.create({
  Component: StepSceneInner,
  layout: "absolute-fill",
  schema: {
    ...Interactive.backgroundSchema,
    section: { type: "string", default: "", description: "Section label" },
    heading: { type: "string", default: "", description: "Instruction" },
    body: {
      type: "string",
      default: "",
      description: "Details; wrap a button name in ** to make it bold",
    },
    image: {
      type: "string",
      default: "",
      description: "Screenshot path inside public/",
    },
    imageAspect: {
      type: "number",
      default: 1.6,
      min: 0.5,
      max: 3,
      step: 0.01,
      description: "Screenshot width divided by height",
      hiddenFromList: false,
    },
    focusX: position("Zoom centre, left to right", 0.5),
    focusY: position("Zoom centre, top to bottom", 0.5),
    zoom: {
      type: "number",
      default: 1,
      min: 1,
      max: 4,
      step: 0.05,
      description: "Zoom",
      hiddenFromList: false,
    },
    highlightOneX: position("Highlight 1 left", 0),
    highlightOneY: position("Highlight 1 top", 0),
    highlightOneWidth: position("Highlight 1 width (0 hides it)", 0),
    highlightOneHeight: position("Highlight 1 height", 0),
    highlightTwoX: position("Highlight 2 left", 0),
    highlightTwoY: position("Highlight 2 top", 0),
    highlightTwoWidth: position("Highlight 2 width (0 hides it)", 0),
    highlightTwoHeight: position("Highlight 2 height", 0),
  },
});
