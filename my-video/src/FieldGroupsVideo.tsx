import { Track, useVideoConfig } from "remotion";
import { LinkScene } from "./LinkScene";
import { RulesScene } from "./RulesScene";
import { ShotScene } from "./ShotScene";
import { TitleScene } from "./TitleScene";
import { colors } from "./theme";

const sceneStyle = {
  backgroundColor: colors.background,
  justifyContent: "center",
  alignItems: "center",
} as const;

export const FieldGroupsVideo = () => {
  const { fps } = useVideoConfig();

  return (
    <Track name="Scenes">
      <TitleScene
        name="Intro"
        durationInFrames={3.5 * fps}
        eyebrow="Documenso"
        title="Field Groups"
        subtitle="Link fields so they act as one when your recipient signs."
        style={sceneStyle}
      />
      <LinkScene
        name="What a group does"
        from={3.5 * fps}
        durationInFrames={5.5 * fps}
        heading="Give fields the same Group ID"
        caption="Type it once. Every field in the group fills in."
        groupId="company_name"
        value="Acme Inc"
        style={sceneStyle}
      />
      <RulesScene
        name="Group rules"
        from={9 * fps}
        durationInFrames={4.5 * fps}
        heading="Fields in a group must share"
        ruleOne="The same field type"
        ruleTwo="The same recipient"
        ruleThree="The same validation settings"
        footnote="Signature, initials and date fields can't be grouped."
        style={sceneStyle}
      />
      <ShotScene
        name="Create a group"
        from={13.5 * fps}
        durationInFrames={5 * fps}
        step="Step 1"
        heading="Name the group"
        body="Select a field, open Advanced and type a Group ID. Then pick that group on each field you want to link."
        image="field-groups/join-group.webp"
        imageAspect={1.6}
        focusX={0.89}
        focusY={0.84}
        zoom={2.4}
        style={sceneStyle}
      />
      <ShotScene
        name="Checkbox rule"
        from={18.5 * fps}
        durationInFrames={5 * fps}
        step="Step 2"
        heading="Set one rule for checkboxes"
        body="A rule like Select at least 3 counts ticks across every field in the group."
        image="field-groups/checkbox-group-settings.webp"
        imageAspect={1.6}
        focusX={0.89}
        focusY={0.56}
        zoom={2}
        style={sceneStyle}
      />
      <ShotScene
        name="Group bar while signing"
        from={23.5 * fps}
        durationInFrames={4.5 * fps}
        step="Signing"
        heading="Recipients see the whole group"
        body="A bar shows each field's place in the group, with arrows to move between them."
        image="field-groups/signing-group-bar.webp"
        imageAspect={1.06}
        focusX={0.22}
        focusY={0.26}
        zoom={1.8}
        style={sceneStyle}
      />
      <ShotScene
        name="Shared value while signing"
        from={28 * fps}
        durationInFrames={4 * fps}
        step="Signing"
        heading="Fill in once"
        body="Both Company name fields now read Acme Inc."
        image="field-groups/signing-shared-value.webp"
        imageAspect={1.06}
        focusX={0.35}
        focusY={0.55}
        zoom={1.2}
        style={sceneStyle}
      />
      <TitleScene
        name="Outro"
        from={32 * fps}
        durationInFrames={3.5 * fps}
        eyebrow="Try it in the document editor"
        title="Field Groups"
        subtitle="Advanced → Group ID"
        style={sceneStyle}
      />
    </Track>
  );
};
