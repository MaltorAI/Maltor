import { Bubble, BubbleContent } from "@maltor/ui/components/ui/bubble";
import { Button } from "@maltor/ui/components/ui/button";
import {
  Message,
  MessageContent,
  MessageHeader,
} from "@maltor/ui/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@maltor/ui/components/ui/message-scroller";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas } from "../../doc/section";

interface DemoTurn {
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly text: string;
}

const INITIAL_TURNS: readonly DemoTurn[] = [
  {
    id: "turn-1",
    role: "user",
    text: "Check the workspace daemon health and list active worktrees.",
  },
  {
    id: "turn-2",
    role: "assistant",
    text: "Daemon maltord is listening on 127.0.0.1:14310 with 2 active worktrees cleanly synced.",
  },
  {
    id: "turn-3",
    role: "user",
    text: "Run pnpm check before preparing the audit handoff.",
  },
  {
    id: "turn-4",
    role: "assistant",
    text: "Formatting, type-aware oxlint, pure OKLCH CSS verification, knip, and unit tests all passed.",
  },
  {
    id: "turn-5",
    role: "user",
    text: "Summarize the lazy chunk boundaries for Streamdown and Mermaid.",
  },
  {
    id: "turn-6",
    role: "assistant",
    text: "Streamdown, Mermaid, KaTeX, and Shiki grammars load dynamically on demand and stay out of first-paint entry bundles.",
  },
];

interface MessageScrollerEntryProps {
  readonly entry: CatalogEntry;
}

export const MessageScrollerEntry = ({ entry }: MessageScrollerEntryProps) => {
  const { t } = useTranslation();
  const [turns, setTurns] = useState<readonly DemoTurn[]>(INITIAL_TURNS);

  const handleAppendTurn = () => {
    const nextIndex = turns.length + 1;
    const isUser = nextIndex % 2 === 1;
    setTurns((prev) => [
      ...prev,
      {
        id: `turn-${nextIndex}`,
        role: isUser ? "user" : "assistant",
        text: isUser
          ? t("messageScrollerSpecimen.appendedUser", { count: nextIndex })
          : t("messageScrollerSpecimen.appendedAssistant", {
              count: nextIndex,
            }),
      },
    ]);
  };

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("messageScrollerDoc.interactiveDesc")}
        title={t("messageScrollerDoc.interactiveTitle")}
      >
        <LiveCanvas flush>
          <div className="border-hairline bg-muted/40 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 text-xs">
            <span className="text-muted-foreground">
              {t("messageScrollerSpecimen.hint")}
            </span>
            <div className="flex items-center gap-2">
              <Button onClick={handleAppendTurn} size="sm" type="button">
                {t("messageScrollerSpecimen.appendButton")}
              </Button>
              <Button
                onClick={() => {
                  setTurns(INITIAL_TURNS);
                }}
                size="sm"
                type="button"
                variant="outline"
              >
                {t("messageScrollerSpecimen.resetButton")}
              </Button>
            </div>
          </div>
          <div className="h-72 p-4">
            <MessageScrollerProvider autoScroll>
              <MessageScroller>
                <MessageScrollerViewport>
                  <MessageScrollerContent className="gap-4">
                    {turns.map((turn) => (
                      <MessageScrollerItem
                        key={turn.id}
                        messageId={turn.id}
                        scrollAnchor={turn.role === "user"}
                      >
                        <Message align={turn.role === "user" ? "end" : "start"}>
                          <MessageContent>
                            <MessageHeader>
                              {turn.role === "user"
                                ? t("messageScrollerSpecimen.userRole")
                                : t("messageScrollerSpecimen.assistantRole")}
                            </MessageHeader>
                            <Bubble
                              align={turn.role === "user" ? "end" : "start"}
                              variant={
                                turn.role === "user" ? "default" : "muted"
                              }
                            >
                              <BubbleContent>{turn.text}</BubbleContent>
                            </Bubble>
                          </MessageContent>
                        </Message>
                      </MessageScrollerItem>
                    ))}
                  </MessageScrollerContent>
                </MessageScrollerViewport>
                <MessageScrollerButton />
              </MessageScroller>
            </MessageScrollerProvider>
          </div>
        </LiveCanvas>
      </DocSection>
    </DocPage>
  );
};
