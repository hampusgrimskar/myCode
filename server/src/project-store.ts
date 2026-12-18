import { randomUUID } from "node:crypto"
import { mkdir, readFile, realpath, rename, stat, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

import { DATA_DIR } from "./data-dir.js"

/** Where the projects are kept. */
export const DEFAULT_PROJECTS_FILE = path.join(DATA_DIR, "projects.json")
/**
 * The projects folder, unless the app settings name another (`projectsFolder`). Visible, like
 * JetBrains' ~/IdeaProjects: blank projects' work folders go in it by default, and the projects'
 * own folders in its PROJECT_FILES_DIR.
 */
export const DEFAULT_PROJECTS_DIR = path.join(os.homedir(), "TangoProjects")
/** The folder of the projects' own folders, in the projects folder (a blank project cannot take its name). */
export const PROJECT_FILES_DIR = "_projects"

/**
 * A project: the folder its sessions start in (root) and the folders linked to it, which its
 * agents work in too (ACP additionalDirectories). A new project always gets a root folder of its
 * own in the projects folder, ~/TangoProjects (`own`), for the project's own files; the user's
 * repos and folders are linked, and nothing is written into them. Projects made before that
 * (the folders of older sessions, `ensure`) have such a folder as their root.
 */
export interface Project {
  id: string
  name: string
  /** Absolute; the agent's working folder. One project per root. */
  root: string
  /** More folders (absolute, real paths, no symlinks), in the order they were added. */
  folders: string[]
  /** Tango made the root folder: Tango may write its files there (project-files.ts). */
  own?: boolean
  /** A blank project's work folder, which Tango made (and may delete with it, when asked). */
  workFolder?: string
  createdAt: string
}

export class ProjectError extends Error {}

function isProject(value: unknown): value is Project {
  const p = value as Project | null
  return (
    typeof p?.id === "string" &&
    typeof p.name === "string" &&
    typeof p.root === "string" &&
    Array.isArray(p.folders) &&
    p.folders.every((f) => typeof f === "string") &&
    typeof p.createdAt === "string"
  )
}

/**
 * The folder name of a project: its name, as a blank project's work folder is named, so the two
 * match (slashes and leading dots become dashes).
 */
export const folderNameOf = (name: string) =>
  name
    .trim()
    .replace(/[/\\:]+/g, "-")
    .replace(/^\.+/, "-")
    .slice(0, 100) || "project"

async function isDirectory(dir: string) {
  try {
    return (await stat(dir)).isDirectory()
  } catch {
    return false
  }
}

/**
 * The projects, in one JSON file. The file is read again for every change, so two servers (the
 * installed app and a dev server) do not undo each other's changes; writes are atomic and in
 * order; the file is readable only by the user.
 */
export class ProjectStore {
  private writing: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly file: string = DEFAULT_PROJECTS_FILE,
    private readonly dir: string = DEFAULT_PROJECTS_DIR
  ) {}

  /** The projects folder of this store (the app setting may name another). */
  get folder() {
    return this.dir
  }

  /** The projects, oldest first; none when the file is missing or unreadable. */
  async list(): Promise<Project[]> {
    try {
      const data = JSON.parse(await readFile(this.file, "utf8")) as { projects?: unknown }
      return Array.isArray(data?.projects) ? data.projects.filter(isProject) : []
    } catch {
      return []
    }
  }

  /** The project whose root is this folder, if any. */
  async forRoot(root: string) {
    return (await this.list()).find((p) => p.root === root)
  }

  /** Reads, changes and writes the list in one go (in order with other changes). */
  private change<T>(edit: (projects: Project[]) => Promise<T> | T): Promise<T> {
    const run = async () => {
      const projects = await this.list()
      const result = await edit(projects)
      await mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 })
      const temp = `${this.file}.${randomUUID()}.tmp`
      await writeFile(temp, JSON.stringify({ projects }, null, 2) + "\n", { mode: 0o600 })
      await rename(temp, this.file)
      return result
    }
    const done = this.writing.then(run, run)
    this.writing = done.catch(() => {})
    return done
  }

  /**
   * Makes a project for each of these folders that has none (their name: the folder's), e.g.
   * the folders of the sessions started before there were projects. Returns how many it made.
   */
  async ensure(roots: string[]) {
    // Nothing to make (the usual case): the file is not written.
    const known = new Set((await this.list()).map((p) => p.root))
    if ([...new Set(roots)].every((root) => known.has(root))) return 0
    return this.change((projects) => {
      let made = 0
      for (const root of new Set(roots)) {
        if (projects.some((p) => p.root === root)) continue
        projects.push({ id: randomUUID(), name: path.basename(root) || root, root, folders: [], createdAt: new Date().toISOString() })
        made++
      }
      return made
    })
  }

  /**
   * A new project, with a folder of its own under `parent` (absolute; the store's projects folder
   * by default), named after it ("-2", "-3", ... if taken), and `linked` linked to it if given
   * (an existing folder, by its real path).
   */
  create(name: string, linked?: string, parent: string = this.dir, { madeLinked = false } = {}) {
    const trimmed = name.trim()
    if (!trimmed) return Promise.reject(new ProjectError("A project needs a name"))
    return this.change(async (projects) => {
      const folders: string[] = []
      if (linked !== undefined) {
        if (!path.isAbsolute(linked) || !(await isDirectory(linked))) throw new ProjectError(`Not a folder: ${linked}`)
        folders.push(await realpath(linked))
      }
      if (!path.isAbsolute(parent)) throw new ProjectError(`Not an absolute path: ${parent}`)
      const base = path.join(parent, PROJECT_FILES_DIR, folderNameOf(trimmed))
      let folder = base
      for (let n = 2; projects.some((p) => p.root === folder) || (await isDirectory(folder)); n++) folder = `${base}-${n}`
      // The user's own work: the usual permissions, not those of Tango's data.
      await mkdir(folder, { recursive: true })
      const project: Project = {
        id: randomUUID(),
        name: trimmed,
        root: folder,
        folders,
        own: true,
        ...(madeLinked && folders[0] ? { workFolder: folders[0] } : {}),
        createdAt: new Date().toISOString(),
      }
      projects.push(project)
      return project
    })
  }

  rename(id: string, name: string) {
    const trimmed = name.trim()
    if (!trimmed) return Promise.reject(new ProjectError("A project needs a name"))
    return this.change((projects) => {
      const project = projects.find((p) => p.id === id)
      if (!project) throw new ProjectError("Unknown project")
      project.name = trimmed
    })
  }

  /**
   * Adds a folder the user trusts: by its real path (an agent may refuse paths through symlinks),
   * not the root or one already in it.
   */
  addFolder(id: string, folder: string) {
    return this.change(async (projects) => {
      const project = projects.find((p) => p.id === id)
      if (!project) throw new ProjectError("Unknown project")
      if (!path.isAbsolute(folder) || !(await isDirectory(folder))) throw new ProjectError(`Not a folder: ${folder}`)
      const real = await realpath(folder)
      if (real === project.root || real === (await realpath(project.root).catch(() => project.root))) {
        throw new ProjectError("This is the project's own folder")
      }
      if (!project.folders.includes(real)) project.folders.push(real)
      return real
    })
  }

  /** Takes a folder out of the project; nothing is deleted from disk. */
  removeFolder(id: string, folder: string) {
    return this.change((projects) => {
      const project = projects.find((p) => p.id === id)
      if (!project) throw new ProjectError("Unknown project")
      project.folders = project.folders.filter((f) => f !== folder)
    })
  }

  /** Forgets a project; its folders, the own one too, stay on disk. */
  remove(id: string) {
    return this.change((projects) => {
      const index = projects.findIndex((p) => p.id === id)
      if (index === -1) throw new ProjectError("Unknown project")
      projects.splice(index, 1)
    })
  }
}
