import { Bubble, BubbleContent } from "@maltor/ui/components/ui/bubble";
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageFooter,
  MessageGroup,
  MessageHeader,
} from "@maltor/ui/components/ui/message";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas } from "../../doc/section";

interface MessageEntryProps {
  readonly entry: CatalogEntry;
}

export const MessageEntry = ({ entry }: MessageEntryProps) => {
  const { t } = useTranslation();

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("messageDoc.layoutDesc")}
        title={t("messageDoc.layoutTitle")}
      >
        <LiveCanvas>
          <div className="mx-auto flex w-full max-w-xl flex-col gap-5">
            <Message align="end">
              <MessageContent>
                <MessageHeader>{t("messageSpecimen.you")}</MessageHeader>
                <Bubble align="end" variant="default">
                  <BubbleContent>
                    {t("messageSpecimen.userPrompt")}
                  </BubbleContent>
                </Bubble>
                <MessageFooter>10:14</MessageFooter>
              </MessageContent>
            </Message>

            <MessageGroup>
              <Message align="start">
                <MessageAvatar className="size-8">
                  <span className="font-mono text-xs font-medium">MA</span>
                </MessageAvatar>
                <MessageContent>
                  <MessageHeader>Maltor Agent</MessageHeader>
                  <Bubble align="start" variant="muted">
                    <BubbleContent>
                      {t("messageSpecimen.assistantFirst")}
                    </BubbleContent>
                  </Bubble>
                  <MessageFooter>10:14 · 412ms</MessageFooter>
                </MessageContent>
              </Message>

              <Message align="start">
                <MessageAvatar className="size-8">
                  <span className="font-mono text-xs font-medium">MA</span>
                </MessageAvatar>
                <MessageContent>
                  <Bubble align="start" variant="ghost">
                    <BubbleContent>
                      {t("messageSpecimen.assistantGhost")}
                    </BubbleContent>
                  </Bubble>
                </MessageContent>
              </Message>
            </MessageGroup>
          </div>
        </LiveCanvas>
      </DocSection>
    </DocPage>
  );
};
