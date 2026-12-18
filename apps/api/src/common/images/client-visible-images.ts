import type { Prisma } from "@prisma/client";

/**
 * Images qu'un client peut consulter (CON-02, §10.4 et §8.7) : disponibles et rangées dans un
 * dossier du jour visible. Une période masquée ou archivée par HOMNET n'est ni affichée, ni
 * téléchargeable, ni comptée, ni reprise dans une vidéo ou une demande d'export du client.
 */
export const CLIENT_VISIBLE_IMAGE = {
  status: "AVAILABLE",
  folder: { visibility: "VISIBLE" },
} satisfies Prisma.ImageWhereInput;
