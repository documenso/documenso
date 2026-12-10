import { Track, useVideoConfig } from "remotion";
import { LinkScene } from "./LinkScene";
import { ListScene } from "./ListScene";
import { StepScene } from "./StepScene";
import { TitleScene } from "./TitleScene";
import { colors } from "./theme";

const sceneStyle = {
  backgroundColor: colors.background,
  justifyContent: "center",
  alignItems: "center",
} as const;

// The scenes follow the order of the Field Groups page in Documenso's docs, so
// the video can sit on that page and a viewer can read along.
export const FieldGroupsVideo = () => {
  const { fps } = useVideoConfig();

  return (
    <Track name="Scenes">
      <TitleScene
        name="Intro"
        durationInFrames={4 * fps}
        eyebrow="Documenso guide"
        title="Field groups"
        subtitle="How to link fields so they act as one when your recipient signs."
        style={sceneStyle}
      />
      <LinkScene
        name="What a group does"
        from={4 * fps}
        durationInFrames={6 * fps}
        heading="Fields that share a Group ID act as one"
        caption="Your recipient types the company name once, and every field in the group fills in."
        groupId="company_name"
        value="Acme Inc"
        style={sceneStyle}
      />
      <ListScene
        name="When to use a group"
        from={10 * fps}
        durationInFrames={7 * fps}
        section="Overview"
        heading="When to use a field group"
        numbered={false}
        itemOneTitle="The same answer appears in several places"
        itemOneDetail="A contract asks for the client's company name on three pages."
        itemTwoTitle="One question is spread across the document"
        itemTwoDetail="Services are listed in two columns, and the recipient picks at least two in total."
        itemThreeTitle=""
        itemThreeDetail=""
        footnote="Fields in a group can be on different pages, or in different files of the same document."
        style={sceneStyle}
      />
      <ListScene
        name="What can be grouped"
        from={17 * fps}
        durationInFrames={7 * fps}
        section="Before you start"
        heading="Fields in a group must be"
        numbered={false}
        itemOneTitle="The same type"
        itemOneDetail="For example, only text fields, or only checkbox fields."
        itemTwoTitle="For the same recipient"
        itemTwoDetail="To collect the same detail from two recipients, create a group for each."
        itemThreeTitle=""
        itemThreeDetail=""
        footnote="**Signature**, **Initials** and **Date** fields can't be grouped. Documents made in the legacy editor don't support groups."
        style={sceneStyle}
      />
      <StepScene
        name="Step 1: add your fields"
        from={24 * fps}
        durationInFrames={8 * fps}
        section="Create a group · Step 1 of 3"
        heading="Add your fields"
        body="In the document editor, go to **Add Fields** and place the fields you want to link. Here, two **Company name** text fields."
        image="field-groups/join-group.webp"
        imageAspect={1.6}
        focusX={0.5}
        focusY={0.6}
        zoom={1.8}
        highlightOneX={0.271}
        highlightOneY={0.398}
        highlightOneWidth={0.191}
        highlightOneHeight={0.044}
        highlightTwoX={0.271}
        highlightTwoY={0.794}
        highlightTwoWidth={0.191}
        highlightTwoHeight={0.044}
        style={sceneStyle}
      />
      <StepScene
        name="Step 2: name the group"
        from={32 * fps}
        durationInFrames={9 * fps}
        section="Create a group · Step 2 of 3"
        heading="Name the group on the first field"
        body="Select the first field and open **Advanced** in the panel on the right. Under **Group ID**, type a name such as **company_name** and press **Enter**. No name in mind? Click **Create Group**."
        image="field-groups/join-group.webp"
        imageAspect={1.6}
        focusX={0.9}
        focusY={0.9}
        zoom={3.1}
        highlightOneX={0.79}
        highlightOneY={0.748}
        highlightOneWidth={0.198}
        highlightOneHeight={0.044}
        highlightTwoX={0.79}
        highlightTwoY={0.862}
        highlightTwoWidth={0.198}
        highlightTwoHeight={0.032}
        style={sceneStyle}
      />
      <StepScene
        name="Step 3: add the other fields"
        from={41 * fps}
        durationInFrames={8 * fps}
        section="Create a group · Step 3 of 3"
        heading="Add the other fields"
        body="Select the next field, open **Advanced** and click **Group ID**. Choose your group from the list. Repeat for each field you want to link."
        image="field-groups/join-group.webp"
        imageAspect={1.6}
        focusX={0.9}
        focusY={0.9}
        zoom={3.1}
        highlightOneX={0.79}
        highlightOneY={0.802}
        highlightOneWidth={0.198}
        highlightOneHeight={0.054}
        highlightTwoX={0}
        highlightTwoY={0}
        highlightTwoWidth={0}
        highlightTwoHeight={0}
        style={sceneStyle}
      />
      <ListScene
        name="Good to know"
        from={49 * fps}
        durationInFrames={7 * fps}
        section="Good to know"
        heading="Joining a group changes the field"
        numbered={false}
        itemOneTitle="It takes the group's shared settings"
        itemOneDetail="Such as its label and whether it's required. This replaces what you set on that field."
        itemTwoTitle="Copies stay in the group"
        itemTwoDetail="To repeat a value on every page, set the **Group ID** on one field, then duplicate it."
        itemThreeTitle=""
        itemThreeDetail=""
        footnote=""
        style={sceneStyle}
      />
      <StepScene
        name="Checkbox rule"
        from={56 * fps}
        durationInFrames={8 * fps}
        section="Checkbox groups"
        heading="Set one rule for the whole group"
        body="Select any checkbox field in the group. Under **Validation**, choose a rule and a number. The rule counts ticks across every field in the group."
        image="field-groups/checkbox-group-settings.webp"
        imageAspect={1.6}
        focusX={0.9}
        focusY={0.373}
        zoom={3.05}
        highlightOneX={0.79}
        highlightOneY={0.34}
        highlightOneWidth={0.2}
        highlightOneHeight={0.048}
        highlightTwoX={0}
        highlightTwoY={0}
        highlightTwoWidth={0}
        highlightTwoHeight={0}
        style={sceneStyle}
      />
      <StepScene
        name="Signing: group bar"
        from={64 * fps}
        durationInFrames={8 * fps}
        section="What your recipient sees"
        heading="The whole group is highlighted"
        body="When your recipient hovers over a grouped field, a bar shows its place in the group. The arrows move between the fields."
        image="field-groups/signing-group-bar.webp"
        imageAspect={1.064}
        focusX={0.452}
        focusY={0.5}
        zoom={1.33}
        highlightOneX={0.095}
        highlightOneY={0.248}
        highlightOneWidth={0.253}
        highlightOneHeight={0.035}
        highlightTwoX={0.095}
        highlightTwoY={0.753}
        highlightTwoWidth={0.338}
        highlightTwoHeight={0.051}
        style={sceneStyle}
      />
      <StepScene
        name="Signing: shared value"
        from={72 * fps}
        durationInFrames={7 * fps}
        section="What your recipient sees"
        heading="Fill in one, and the rest match"
        body="Once your recipient types the company name in one field, every field in the group shows it."
        image="field-groups/signing-shared-value.webp"
        imageAspect={1.064}
        focusX={0.452}
        focusY={0.5}
        zoom={1.33}
        highlightOneX={0.095}
        highlightOneY={0.289}
        highlightOneWidth={0.338}
        highlightOneHeight={0.052}
        highlightTwoX={0.095}
        highlightTwoY={0.753}
        highlightTwoWidth={0.338}
        highlightTwoHeight={0.051}
        style={sceneStyle}
      />
      <StepScene
        name="Signing: checkbox rule"
        from={79 * fps}
        durationInFrames={8 * fps}
        section="What your recipient sees"
        heading="The rule must be met to finish"
        body="If the ticks don't meet your rule, your recipient sees what's needed. They can't complete the document until they fix it."
        image="field-groups/signing-checkbox-rule.webp"
        imageAspect={1.064}
        focusX={0.452}
        focusY={0.52}
        zoom={1.33}
        highlightOneX={0.129}
        highlightOneY={0.604}
        highlightOneWidth={0.223}
        highlightOneHeight={0.04}
        highlightTwoX={0}
        highlightTwoY={0}
        highlightTwoWidth={0}
        highlightTwoHeight={0}
        style={sceneStyle}
      />
      <ListScene
        name="Change or remove"
        from={87 * fps}
        durationInFrames={8 * fps}
        section="Change or remove a group"
        heading="Edit the Group ID on a field"
        numbered={false}
        itemOneTitle="Remove a field from a group"
        itemOneDetail="Select it, clear its **Group ID** and press **Enter**."
        itemTwoTitle="Move a field to another group"
        itemTwoDetail="Select it and choose a different **Group ID**."
        itemThreeTitle="Rename a group"
        itemThreeDetail="Change the **Group ID** on each field. Changing one only moves that field."
        footnote="Changing a field's type or recipient also removes it from its group."
        style={sceneStyle}
      />
      <ListScene
        name="Recap"
        from={95 * fps}
        durationInFrames={7 * fps}
        section="Recap"
        heading="Create a field group in three steps"
        numbered
        itemOneTitle="Add fields of the same type, for the same recipient"
        itemOneDetail=""
        itemTwoTitle="On the first field, type a name under **Advanced → Group ID**"
        itemTwoDetail=""
        itemThreeTitle="On each other field, choose that group from the list"
        itemThreeDetail=""
        footnote="The **Field Groups** page in the Documenso docs covers every field type and setting."
        style={sceneStyle}
      />
    </Track>
  );
};
