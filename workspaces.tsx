import { createBinding, createComputed, For } from "ags"
import AstalHyprland from "gi://AstalHyprland?version=0.1"

const hyprland = AstalHyprland.get_default()
const workspaces = createBinding(hyprland, "workspaces")
const clients = createBinding(hyprland, "clients")
const focused = createBinding(hyprland, "focusedWorkspace")

// Defaults from the fork. Your config does not override these two.
const EMPTY_ICON = ""
const FALLBACK_ICON = "󰣆"

let luaConfig: boolean | null = null

function focusWorkspace(id: number) {
    if (luaConfig === null) {
        try {
            luaConfig = hyprland.message("eval 1") === "ok"
        } catch {
            luaConfig = false
        }
    }

    // hyprland.lua switches with hl.dsp.focus. A plain "workspace" dispatch
    // does not reach that config. This is the same check as WorkspaceService.
    if (luaConfig) {
        hyprland.message(`dispatch hl.dsp.focus({ workspace = '${id}' })`)
        return
    }

    hyprland.dispatch("workspace", String(id))
}

function iconForClient(className: string, title: string, icons: Record<string, string>): string {
    for (const [matcher, icon] of Object.entries(icons)) {
        let pattern = matcher
        let target = className
        if (matcher.startsWith("class:")) {
            pattern = matcher.slice("class:".length)
        } else if (matcher.startsWith("title:")) {
            pattern = matcher.slice("title:".length)
            target = title
        }

        try {
            const flags = matcher.startsWith("class:") || matcher.startsWith("title:") ? "" : "i"
            if (new RegExp(pattern, flags).test(target)) {
                return icon
            }
        } catch {
            continue
        }
    }

    return FALLBACK_ICON
}

function iconsForWorkspace(id: number, icons: Record<string, string>): string[] {
    const open = [...clients()].filter((client) => client.get_workspace()?.get_id() === id)
    if (open.length === 0) {
        return [EMPTY_ICON]
    }

    return open.map((client) =>
        iconForClient(client.get_class() ?? "", client.get_title() ?? "", icons),
    )
}

function WorkspaceButton(id: number, icons: Record<string, string>) {
    const glyphs = createComputed(() => iconsForWorkspace(id, icons))
    const active = createComputed(() => focused()?.get_id() === id)

    return (
        <button
            class={active((on) => (on ? "workspace active" : "workspace"))}
            onClicked={() => focusWorkspace(id)}
        >
            <box spacing={20}>
                <For each={glyphs}>{(glyph) => <label label={glyph} />}</For>
            </box>
        </button>
    )
}

export function Workspaces(count: number, icons: Record<string, string>) {
    // monitorSpecific is false, so this is workspaces 1..count plus any
    // workspace Hyprland currently has. Negative ids are special workspaces.
    const ids = createComputed(() => {
        const live = [...workspaces()]
            .map((workspace) => workspace.get_id())
            .filter((id) => id > 0)
        const shown = new Set<number>()
        for (let id = 1; id <= count; id++) {
            shown.add(id)
        }
        for (const id of live) {
            shown.add(id)
        }
        return [...shown].sort((a, b) => a - b)
    })

    return (
        <box class="workspaces" spacing={8}>
            <For each={ids}>{(id) => WorkspaceButton(id, icons)}</For>
        </box>
    )
}
