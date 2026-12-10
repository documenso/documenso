import {
  Easing,
  Img,
  Interactive,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { colors, fontFamily } from "./theme";

type ShotSceneProps = {
  readonly step: string;
  readonly heading: string;
  readonly body: string;
  readonly image: string;
  // Width divided by height of the screenshot, so the frame shows it uncropped.
  readonly imageAspect: number;
  // Fractions of the screenshot's width and height that the zoom moves towards.
  readonly focusX: number;
  readonly focusY: number;
  readonly zoom: number;
};

const frameMaxWidth = 700;
const frameMaxHeight = 600;

const ShotSceneInner = ({
  step,
  heading,
  body,
  image,
  imageAspect,
  focusX,
  focusY,
  zoom,
}: ShotSceneProps) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const frameWidth = Math.min(frameMaxWidth, frameMaxHeight * imageAspect);
  const frameHeight = frameWidth / imageAspect;

  const progress = interpolate(frame, [0.6 * fps, 3.6 * fps], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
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

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 56,
        padding: "0 64px",
        fontFamily,
      }}
    >
      <div
        style={{
          width: 420,
          display: "flex",
          flexDirection: "column",
          gap: 22,
          opacity: interpolate(frame, [0, 0.5 * fps], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          }),
          translate: interpolate(
            frame,
            [0, 0.6 * fps],
            ["-30px 0px", "0px 0px"],
            {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
              easing: Easing.bezier(0.16, 1, 0.3, 1),
            },
          ),
        }}
      >
        <Interactive.Div
          name="Step"
          style={{
            color: colors.green,
            fontSize: 28,
            fontWeight: 700,
            letterSpacing: 3,
            textTransform: "uppercase",
          }}
        >
          {step}
        </Interactive.Div>
        <Interactive.Div
          name="Heading"
          style={{
            color: colors.text,
            fontSize: 54,
            fontWeight: 800,
            lineHeight: 1.1,
          }}
        >
          {heading}
        </Interactive.Div>
        <Interactive.Div
          name="Body"
          style={{ color: colors.muted, fontSize: 32, lineHeight: 1.35 }}
        >
          {body}
        </Interactive.Div>
      </div>

      <div
        style={{
          position: "relative",
          width: frameWidth,
          height: frameHeight,
          borderRadius: 20,
          overflow: "hidden",
          backgroundColor: "#FFFFFF",
          boxShadow: "0 30px 80px rgba(0, 0, 0, 0.45)",
          opacity: interpolate(frame, [0.1 * fps, 0.6 * fps], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          }),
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
      </div>
    </div>
  );
};

export const ShotScene = Interactive.create({
  Component: ShotSceneInner,
  layout: "absolute-fill",
  schema: {
    ...Interactive.backgroundSchema,
    step: { type: "string", default: "", description: "Step label" },
    heading: { type: "string", default: "", description: "Heading" },
    body: { type: "string", default: "", description: "Body" },
    image: {
      type: "asset",
      assetType: "image",
      default: undefined,
      description: "Screenshot",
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
    focusX: {
      type: "number",
      default: 0.5,
      min: 0,
      max: 1,
      step: 0.01,
      description: "Zoom focus, across",
      hiddenFromList: false,
    },
    focusY: {
      type: "number",
      default: 0.5,
      min: 0,
      max: 1,
      step: 0.01,
      description: "Zoom focus, down",
      hiddenFromList: false,
    },
    zoom: {
      type: "number",
      default: 1.1,
      min: 1,
      max: 4,
      step: 0.05,
      description: "Zoom at the end of the scene",
      hiddenFromList: false,
    },
  },
});
