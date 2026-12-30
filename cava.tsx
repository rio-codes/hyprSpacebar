import { createBinding, createComputed } from "ags"
import AstalCava from "gi://AstalCava?version=0.1"
import AstalMpris from "gi://AstalMpris?version=0.1"

const BARS = ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"]
const BAR_COUNT = 8
const mpris = AstalMpris.get_default()
const players = createBinding(mpris, "players")

export function Cava() {
    const cava = AstalCava.get_default()
    if (cava === null) {
        return <box />
    }

    cava.set_bars(BAR_COUNT)
    const values = createBinding(cava, "values")
    const bars = createComputed(() =>
        [...values()]
            .slice(0, BAR_COUNT)
            .map((value) => {
                const index = Math.min(BARS.length - 1, Math.max(0, Math.floor(value * BARS.length)))
                return BARS[index]
            })
            .join(""),
    )
    // showActiveOnly is true: the bars appear only while a player exists.
    const visible = createComputed(() => [...players()].length > 0)

    return (
        <box class="cava" visible={visible} hexpand={false} spacing={6}>
            <label class="cava icon" label="" />
            <label class="cava bars" label={bars} />
        </box>
    )
}
