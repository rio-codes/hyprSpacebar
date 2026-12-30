import { createBinding, createComputed, createEffect, createState } from "ags"
import { Gdk } from "ags/gtk3"
import AstalWp from "gi://AstalWp?version=0.1"

const wp = AstalWp.get_default()
const speaker = createBinding(wp, "defaultSpeaker")

function volumeIcon(muted: boolean, level: number): string {
    if (muted || level <= 0) {
        return "󰝟"
    }
    const percent = level * 100
    if (percent >= 66) {
        return "󰕾"
    }
    if (percent >= 34) {
        return "󰖀"
    }
    return "󰕿"
}

export function Volume() {
    const [revision, setRevision] = createState(0)

    createEffect(() => {
        const node = speaker()
        if (node === null || node === undefined) {
            setRevision((value) => value + 1)
            return
        }
        createBinding(node, "volume")()
        createBinding(node, "mute")()
        setRevision((value) => value + 1)
    })

    const view = createComputed(() => {
        revision()
        const node = wp.get_default_speaker()
        if (node === null || node === undefined) {
            return { icon: "󰝟", label: "--" }
        }
        const level = node.get_volume()
        return {
            icon: volumeIcon(node.get_mute(), level),
            label: `${Math.round(level * 100)}%`,
        }
    })

    return (
        <button
            class="volume"
            tooltipText="Scroll to change volume. Click to mute."
            onClicked={() => {
                const node = wp.get_default_speaker()
                node?.set_mute(!node.get_mute())
            }}
            onScrollEvent={(_widget, event) => {
                const node = wp.get_default_speaker()
                if (node === null || node === undefined) {
                    return
                }
                const direction = event.get_scroll_direction()[1]
                const next = node.get_volume() + (direction === Gdk.ScrollDirection.UP ? 0.05 : -0.05)
                node.set_volume(Math.min(1.5, Math.max(0, next)))
            }}
        >
            <box spacing={6}>
                <label label={view((item) => item.icon)} />
                <label label={view((item) => item.label)} />
            </box>
        </button>
    )
}
