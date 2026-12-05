import { create } from "zustand";
import { persist } from "zustand/middleware";
import { deleteProject, firebaseAuth, saveProject } from "@/lib/firebase";
import type { CreativeStrategy, StrategyMetrics } from "./creative-strategy";
import type { MediaArtifact, MediaStage, MediaStoryboard } from "./media-storyboard";
import type { QaReport, Storyboard, Strategy } from "./types";

export type StudioProject = {
  id: string;
  name: string;
  briefText: string;
  duration: number;
  aspectRatio: "9:16" | "16:9" | "1:1";
  strategy: Strategy | null;
  creativeStrategy?: CreativeStrategy | null;
  strategyMetrics?: StrategyMetrics | null;
  storyboard: Storyboard | null;
  mediaStoryboard?: MediaStoryboard;
  mediaArtifacts?: Partial<Record<MediaStage, MediaArtifact>>;
  mediaRunId?: string | null;
  mediaExportRetryId?: string | null;
  mediaJobIds?: string[];
  status: "planning" | "planned" | "generating" | "ready" | "failed";
  error: string | null;
  videoUrl: string | null;
  providerJobId: string | null;
  model: string | null;
  qa: QaReport | null;
  referenceUrl: string | null;
  createdAt: string;
  updatedAt: string;
};

type StudioState = {
  projects: Record<string, StudioProject>;
  upsert: (project: StudioProject) => void;
  patch: (id: string, partial: Partial<StudioProject>) => void;
  remove: (id: string) => void;
};

export const useStudio = create<StudioState>()(
  persist(
    (set) => ({
      projects: {},
      upsert: (project) => {
        const next = { ...project, updatedAt: new Date().toISOString() };
        set((state) => ({ projects: { ...state.projects, [project.id]: next } }));
        const uid = firebaseAuth()?.currentUser?.uid;
        if (uid) void saveProject(uid, next).catch(() => undefined);
      },
      patch: (id, partial) =>
        set((state) => {
          const current = state.projects[id];
          if (!current) return state;
          const next = { ...current, ...partial, updatedAt: new Date().toISOString() };
          const uid = firebaseAuth()?.currentUser?.uid;
          if (uid) void saveProject(uid, next).catch(() => undefined);
          return { projects: { ...state.projects, [id]: next } };
        }),
      remove: (id) =>
        set((state) => {
          const next = { ...state.projects };
          delete next[id];
          const uid = firebaseAuth()?.currentUser?.uid;
          if (uid) void deleteProject(uid, id).catch(() => undefined);
          return { projects: next };
        }),
    }),
    { name: "nomadguard-studio" },
  ),
);
