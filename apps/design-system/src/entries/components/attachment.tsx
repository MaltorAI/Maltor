import {
  Cancel01Icon,
  Download01Icon,
  File01Icon,
  Image01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
} from "@maltor/ui/components/ui/attachment";
import { toast } from "@maltor/ui/components/ui/toast";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas } from "../../doc/section";

interface AttachmentEntryProps {
  readonly entry: CatalogEntry;
}

export const AttachmentEntry = ({ entry }: AttachmentEntryProps) => {
  const { t } = useTranslation();

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("attachmentDoc.statesDesc")}
        title={t("attachmentDoc.statesTitle")}
      >
        <LiveCanvas>
          <AttachmentGroup>
            <Attachment state="done">
              <AttachmentMedia variant="icon">
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={File01Icon}
                  strokeWidth={1.75}
                />
              </AttachmentMedia>
              <AttachmentContent>
                <AttachmentTitle>architecture-spec.md</AttachmentTitle>
                <AttachmentDescription>Markdown · 48 KB</AttachmentDescription>
              </AttachmentContent>
              <AttachmentActions>
                <AttachmentAction
                  aria-label={t("attachmentSpecimen.downloadLabel")}
                  onClick={() => {
                    toast.add({
                      title: t("attachmentSpecimen.downloadToast"),
                      type: "info",
                    });
                  }}
                >
                  <HugeiconsIcon
                    aria-hidden="true"
                    icon={Download01Icon}
                    strokeWidth={1.75}
                  />
                </AttachmentAction>
              </AttachmentActions>
            </Attachment>

            <Attachment state="uploading">
              <AttachmentMedia variant="icon">
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={Image01Icon}
                  strokeWidth={1.75}
                />
              </AttachmentMedia>
              <AttachmentContent>
                <AttachmentTitle>desktop-capture.png</AttachmentTitle>
                <AttachmentDescription>
                  {t("attachmentSpecimen.uploading")}
                </AttachmentDescription>
              </AttachmentContent>
            </Attachment>

            <Attachment state="processing">
              <AttachmentMedia variant="icon">
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={File01Icon}
                  strokeWidth={1.75}
                />
              </AttachmentMedia>
              <AttachmentContent>
                <AttachmentTitle>trace-bundle.ndjson</AttachmentTitle>
                <AttachmentDescription>
                  {t("attachmentSpecimen.processing")}
                </AttachmentDescription>
              </AttachmentContent>
            </Attachment>

            <Attachment state="error">
              <AttachmentMedia variant="icon">
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={File01Icon}
                  strokeWidth={1.75}
                />
              </AttachmentMedia>
              <AttachmentContent>
                <AttachmentTitle>oversized-dump.bin</AttachmentTitle>
                <AttachmentDescription>
                  {t("attachmentSpecimen.errorDesc")}
                </AttachmentDescription>
              </AttachmentContent>
              <AttachmentActions>
                <AttachmentAction
                  aria-label={t("attachmentSpecimen.removeLabel")}
                  onClick={() => {
                    toast.add({
                      title: t("attachmentSpecimen.removeToast"),
                      type: "info",
                    });
                  }}
                >
                  <HugeiconsIcon
                    aria-hidden="true"
                    icon={Cancel01Icon}
                    strokeWidth={1.75}
                  />
                </AttachmentAction>
              </AttachmentActions>
            </Attachment>

            <Attachment state="idle">
              <AttachmentMedia variant="icon">
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={File01Icon}
                  strokeWidth={1.75}
                />
              </AttachmentMedia>
              <AttachmentContent>
                <AttachmentTitle>draft-notes.txt</AttachmentTitle>
                <AttachmentDescription>
                  {t("attachmentSpecimen.idleDesc")}
                </AttachmentDescription>
              </AttachmentContent>
            </Attachment>
          </AttachmentGroup>
        </LiveCanvas>
      </DocSection>

      <DocSection
        description={t("attachmentDoc.sizesDesc")}
        title={t("attachmentDoc.sizesTitle")}
      >
        <LiveCanvas>
          <div className="flex flex-wrap items-start gap-4">
            {(["default", "sm", "xs"] as const).map((size) => (
              <Attachment key={size} size={size} state="done">
                <AttachmentMedia variant="icon">
                  <HugeiconsIcon
                    aria-hidden="true"
                    icon={File01Icon}
                    strokeWidth={1.75}
                  />
                </AttachmentMedia>
                <AttachmentContent>
                  <AttachmentTitle>size-{size}.ts</AttachmentTitle>
                  <AttachmentDescription>TypeScript</AttachmentDescription>
                </AttachmentContent>
              </Attachment>
            ))}

            <Attachment orientation="vertical" state="done">
              <AttachmentMedia variant="icon">
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={Image01Icon}
                  strokeWidth={1.75}
                />
              </AttachmentMedia>
              <AttachmentContent>
                <AttachmentTitle>vertical.png</AttachmentTitle>
                <AttachmentDescription>1280×800</AttachmentDescription>
              </AttachmentContent>
            </Attachment>
          </div>
        </LiveCanvas>
      </DocSection>
    </DocPage>
  );
};
