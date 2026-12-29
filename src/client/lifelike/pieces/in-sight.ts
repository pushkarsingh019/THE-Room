// Which of the furniture that is out is to be seen. All of it, but for the stand that a record's sleeve leans in: with
// nothing in it that looks like something left behind. So it is there while a record is on, and while decorating, when
// it can be given another place. (Nothing else is put where it stands: then the sleeve would come up through it.)
import type { PieceProps } from "../../../shared/pieces";
import { deckNow } from "../../music/deck";
import { get } from "../../store";

export const inSight = (p: PieceProps) => p.kind !== "record-sleeve" || get().decorating || !!deckNow().cover;
