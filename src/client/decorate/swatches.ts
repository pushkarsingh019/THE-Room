// The paints, cloths and woods there are to choose from: a few that go with the light of this room at any hour, and with
// each other. "" is as it was made.
import type { Finish } from "../../shared/finishes";

export interface Swatch {
  name: string;
  colour: string;
}
export const SWATCHES: Record<Finish, Swatch[]> = {
  paint: [
    { name: "as it was", colour: "" },
    { name: "chalk", colour: "#f1ede4" },
    { name: "rose", colour: "#dcb9ab" },
    { name: "clay", colour: "#c48e72" },
    { name: "ochre", colour: "#d3ad66" },
    { name: "sage", colour: "#a7b197" },
    { name: "forest", colour: "#4d6253" },
    { name: "dusk", colour: "#8ea2b2" },
    { name: "ink", colour: "#3d4654" },
  ],
  cloth: [
    { name: "as it was", colour: "" },
    { name: "oat", colour: "#cdc0aa" },
    { name: "rust", colour: "#a5563a" },
    { name: "mustard", colour: "#bf913d" },
    { name: "moss", colour: "#5d6847" },
    { name: "navy", colour: "#35455f" },
    { name: "plum", colour: "#6b404d" },
    { name: "charcoal", colour: "#4a4a4d" },
  ],
  wood: [
    { name: "as it was", colour: "" },
    { name: "ash", colour: "#d6c3a4" },
    { name: "cherry", colour: "#9a5a3a" },
    { name: "walnut", colour: "#6a4a34" },
    { name: "black", colour: "#35302c" },
    { name: "driftwood", colour: "#9a9186" },
  ],
};

/** What a cushion or anything else that takes a colour can be, besides the colours of the two people. */
export const COLOURS: Swatch[] = [
  { name: "cream", colour: "#e4d8c0" },
  { name: "rust", colour: "#b0593a" },
  { name: "mustard", colour: "#cf9b3c" },
  { name: "olive", colour: "#6f7a4a" },
  { name: "teal", colour: "#3f7376" },
  { name: "blue", colour: "#4a6a94" },
  { name: "plum", colour: "#7c4a5c" },
  { name: "charcoal", colour: "#48474a" },
];
