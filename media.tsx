import { createBinding, createComputed, createEffect, createState } from "ags"
import AstalMpris from "gi://AstalMpris?version=0.1"

const mpris = AstalMpris.get_default()
const players = createBinding(mpris, "players")

const PLAYER_ICONS: Array<[string, string]> = [
    ["spotify", "󰓇"],
    ["youtube|pear", "󰎆"],
    ["zen|firefox", "󰈹"],
    ["vlc", "󰕼"],
    ["mpv", ""],
]

function playerIcon(identity: string): string {
    const found = PLAYER_ICONS.find(([pattern]) => new RegExp(pattern, "i").test(identity))
    return found?.[1] ?? "󰝚"
}

function mediaText(artist: string, title: string, limit: number): string {
    const artistPart = artist.length > 0 ? `${artist} - ` : ""
    const text = `${artistPart}${title}`.trim()
    const label = text.length > 0 ? text : "Media"
    if (limit > 0 && label.length > limit) {
        return label.substring(0, limit).trim() + "..."
    }
    return label
}

function isPreferred(player: AstalMpris.Player, preferred: string): boolean {
    const want = preferred.toLowerCase()
    if (want.length === 0) {
        return false
    }
    const bus = (player.get_bus_name() ?? "").toLowerCase()
    const identity = (player.get_identity() ?? "").toLowerCase()
    return bus === want || bus.endsWith(`.${want}`) || bus.includes(want) || identity.includes(want)
}

function chosenPlayer(preferred: string): AstalMpris.Player | undefined {
    const list = [...mpris.get_players()]
    if (preferred.length === 0) {
        return list[0]
    }
    return list.find((player) => isPreferred(player, preferred))
}

export function Media(truncationSize: number, preferredPlayer: string) {
    const [revision, setRevision] = createState(0)

    // players changes when a player appears. title and artist change on the
    // same player object, so those two properties need their own subscription.
    createEffect(() => {
        players()
        const player = chosenPlayer(preferredPlayer)
        if (player === undefined) {
            setRevision((value) => value + 1)
            return
        }
        createBinding(player, "title")()
        createBinding(player, "artist")()
        setRevision((value) => value + 1)
    })

    const view = createComputed(() => {
        revision()
        const player = chosenPlayer(preferredPlayer)
        if (player === undefined) {
            return { icon: "󰝚", label: "Media" }
        }
        return {
            icon: playerIcon(player.get_identity() ?? player.get_bus_name() ?? ""),
            label: mediaText(player.get_artist() ?? "", player.get_title() ?? "", truncationSize),
        }
    })

    return (
        <button
            class="media"
            onClicked={() => {
                chosenPlayer(preferredPlayer)?.play_pause()
            }}
        >
            <box spacing={8}>
                <label class="media icon" label={view((item) => item.icon)} />
                <label class="media text" label={view((item) => item.label)} />
            </box>
        </button>
    )
}
