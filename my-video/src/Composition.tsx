import { Composition } from "remotion";
import { FieldGroupsVideo } from "./FieldGroupsVideo";

export const MyComposition = () => {
  return (
    <Composition
      id="FieldGroups"
      component={FieldGroupsVideo}
      durationInFrames={1065}
      fps={30}
      width={1280}
      height={720}
    />
  );
};
