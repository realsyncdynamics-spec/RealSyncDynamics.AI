import { createContext, useContext } from 'react';

/** Presentation only: a module can open the shell's shared tools panel. */
export const WorkspaceToolsContext = createContext<(() => void) | null>(null);
export function useWorkspaceTools() { return useContext(WorkspaceToolsContext); }
