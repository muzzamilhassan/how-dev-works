import React from "react";
import { Composition } from "remotion";
import { DiagramExplainer, type TimelineProps } from "../src/DiagramExplainer";
import { Thumbnail, type ThumbnailProps } from "../src/Thumbnail";
import { DiagramShort, SHORT_H, SHORT_W, type ShortProps } from "../src/DiagramShort";
import { ConceptShort, CONCEPT_H, CONCEPT_W, type ConceptProps } from "../src/ConceptShort";
import { ComparisonShort, type CompareProps } from "../src/ComparisonShort";
import { ShotsExplainer, type ShotsProps } from "../src/ShotsExplainer";
import { FlowExplainer, type FlowProps } from "../src/flow/FlowExplainer";
import { FlowShort, SHORT_W as FLOW_SHORT_W, SHORT_H as FLOW_SHORT_H, type FlowShortProps } from "../src/flow/FlowShort";

const EMPTY: TimelineProps = {
  spec: {} as TimelineProps["spec"],
  beats: [],
  totalMs: 1000,
  fps: 30,
};

// episode thumbnail (tools/episode-thumbnail.mjs renders one still of it): same length as
// the episode so DiagramExplainer inside it sees the frame/duration it saw in the video
const EMPTY_THUMB: ThumbnailProps = { ...EMPTY };

// native vertical Short (make-short.mjs): episode props + the slice; runs the slice's length
const EMPTY_SHORT: ShortProps = { ...EMPTY };

export const RemotionRoot: React.FC = () => {
  return (
    <>
    <Composition
      id="DiagramExplainer"
      component={DiagramExplainer}
      durationInFrames={30}
      fps={30}
      width={1920}
      height={1080}
      defaultProps={EMPTY}
      calculateMetadata={({ props }) => ({
        durationInFrames: Math.max(
          Math.ceil(((props.totalMs + (props.spec.tailMs ?? 900)) / 1000) * props.fps),
          10
        ),
        fps: 30,
        width: 1920,
        height: 1080,
        props,
      })}
    />
    <Composition
      id="Thumbnail"
      component={Thumbnail}
      durationInFrames={30}
      fps={30}
      width={1280}
      height={720}
      defaultProps={EMPTY_THUMB}
      calculateMetadata={({ props }) => ({
        durationInFrames: Math.max(
          Math.ceil(((props.totalMs + (props.spec.tailMs ?? 900)) / 1000) * props.fps),
          10
        ),
        fps: 30,
        width: 1280,
        height: 720,
        props,
      })}
    />
    <Composition
      id="DiagramShort"
      component={DiagramShort}
      durationInFrames={30}
      fps={30}
      width={SHORT_W}
      height={SHORT_H}
      defaultProps={EMPTY_SHORT}
      calculateMetadata={({ props }) => ({
        durationInFrames: Math.max(Math.ceil(((props.short?.totalMs ?? 1000) / 1000) * 30), 10),
        fps: 30,
        width: SHORT_W,
        height: SHORT_H,
        props,
      })}
    />
    {/* standalone concept Short (shorts/<id>.json via make.mjs): narration length + tail */}
    <Composition
      id="ConceptShort"
      component={ConceptShort}
      durationInFrames={30}
      fps={30}
      width={CONCEPT_W}
      height={CONCEPT_H}
      defaultProps={{ spec: {} as ConceptProps["spec"], beats: [], totalMs: 1000, fps: 30 }}
      calculateMetadata={({ props }) => ({
        durationInFrames: Math.max(Math.ceil(((props.totalMs + (props.spec.tailMs ?? 900)) / 1000) * 30), 10),
        fps: 30,
        width: CONCEPT_W,
        height: CONCEPT_H,
        props,
      })}
    />
    {/* shots episode (kind "shots"): objects morphing between keyframed states, one continuous shot */}
    <Composition
      id="ShotsExplainer"
      component={ShotsExplainer}
      durationInFrames={30}
      fps={30}
      width={1920}
      height={1080}
      defaultProps={{ spec: {} as ShotsProps["spec"], beats: [], totalMs: 1000, fps: 30 }}
      calculateMetadata={({ props }) => ({
        durationInFrames: Math.max(Math.ceil(((props.totalMs + (props.spec.tailMs ?? 900)) / 1000) * 30), 10),
        fps: 30,
        width: 1920,
        height: 1080,
        props,
      })}
    />
    {/* flow episode (kind "flow", Jan 2027): fixed frame + a stage built word by word */}
    <Composition
      id="FlowExplainer"
      component={FlowExplainer}
      durationInFrames={30}
      fps={30}
      width={1920}
      height={1080}
      defaultProps={{ spec: {} as FlowProps["spec"], beats: [], totalMs: 1000, fps: 30 }}
      calculateMetadata={({ props }) => ({
        durationInFrames: Math.max(Math.ceil(((props.totalMs + (props.spec.tailMs ?? 1500)) / 1000) * 30), 10),
        fps: 30,
        width: 1920,
        height: 1080,
        props,
      })}
    />
    {/* flow Short (kind "flow-short"): the flow template, vertical, with a chosen subtitle design */}
    <Composition
      id="FlowShort"
      component={FlowShort}
      durationInFrames={30}
      fps={30}
      width={FLOW_SHORT_W}
      height={FLOW_SHORT_H}
      defaultProps={{ spec: {} as FlowShortProps["spec"], beats: [], totalMs: 1000, fps: 30 }}
      calculateMetadata={({ props }) => ({
        durationInFrames: Math.max(Math.ceil(((props.totalMs + (props.spec.tailMs ?? 1200)) / 1000) * 30), 10),
        fps: 30,
        width: FLOW_SHORT_W,
        height: FLOW_SHORT_H,
        props,
      })}
    />
    {/* "X vs Y" comparison Short (shorts/<id>.json, kind compare-short) */}
    <Composition
      id="ComparisonShort"
      component={ComparisonShort}
      durationInFrames={30}
      fps={30}
      width={CONCEPT_W}
      height={CONCEPT_H}
      defaultProps={{ spec: {} as CompareProps["spec"], beats: [], totalMs: 1000, fps: 30 }}
      calculateMetadata={({ props }) => ({
        durationInFrames: Math.max(Math.ceil(((props.totalMs + (props.spec.tailMs ?? 900)) / 1000) * 30), 10),
        fps: 30,
        width: CONCEPT_W,
        height: CONCEPT_H,
        props,
      })}
    />
    </>
  );
};
