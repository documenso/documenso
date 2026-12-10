import { colors } from "./theme";

type RichTextProps = {
  readonly text: string;
};

// Text wrapped in **double asterisks** is drawn bold, so an instruction can
// name the exact button or setting the viewer looks for.
export const RichText = ({ text }: RichTextProps) => {
  const parts = text.split("**");

  return (
    <>
      {parts.map((part, index) => {
        if (index % 2 === 0) {
          return <span key={index}>{part}</span>;
        }

        return (
          <strong key={index} style={{ color: colors.text, fontWeight: 700 }}>
            {part}
          </strong>
        );
      })}
    </>
  );
};
