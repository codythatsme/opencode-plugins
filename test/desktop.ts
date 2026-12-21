import { readFileSync } from "node:fs"

export interface DesktopElement {
  key?: string
  label?: string
  text?: string
  path: string
  role?: string
  rect: number[]
  focusable?: boolean
  focused?: boolean
  inert?: boolean
}

export function readTree(file: string): { elements: DesktopElement[]; warnings: string[] } {
  return JSON.parse(readFileSync(file, "utf8"))
}
