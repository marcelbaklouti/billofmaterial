export type ProjectErrorCode =
  | "no-manifest"
  | "invalid-manifest"
  | "invalid-lockfile"
  | "unsupported-lockfile"
  | "no-dependencies"
  | "too-many-components"

export class ProjectError extends Error {
  readonly code: ProjectErrorCode

  constructor(code: ProjectErrorCode, message: string) {
    super(message)
    this.name = "ProjectError"
    this.code = code
  }
}
