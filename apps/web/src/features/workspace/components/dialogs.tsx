import { Folder01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { Project, ProjectId } from "@maltor/contract";
import { Button } from "@maltor/ui/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@maltor/ui/components/ui/dialog";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@maltor/ui/components/ui/field";
import { Input } from "@maltor/ui/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@maltor/ui/components/ui/select";
import type { SyntheticEvent } from "react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { useFocusScope } from "@/hooks/use-focus-scope";

const UNASSIGNED_PROJECT_VALUE = "__none__";

export interface NewProjectDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly isSubmitting: boolean;
  readonly onCreateProject: (input: {
    name: string;
    directories: string[];
  }) => Promise<unknown>;
}

/** Modal dialog for creating a new workspace project with optional local directories. */
export const NewProjectDialog = ({
  open,
  onOpenChange,
  isSubmitting,
  onCreateProject,
}: NewProjectDialogProps) => {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [directory, setDirectory] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const nameId = useId();
  const dirId = useId();

  useFocusScope("dialog-drawer", open);

  const hasDirectoryPicker =
    globalThis.window?.__MALTOR_DESKTOP__ !== undefined;

  const handlePickDirectory = async (): Promise<void> => {
    const picked = await globalThis.window?.__MALTOR_DESKTOP__?.pickDirectory();
    if (typeof picked === "string" && picked.trim().length > 0) {
      setDirectory(picked);
    }
  };

  const handleSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedName = name.trim();
    if (trimmedName.length === 0) {
      setErrorMessage(t("workspace.newProjectNameRequired"));
      return;
    }
    const trimmedDir = directory.trim();
    setErrorMessage(null);
    const submitAsync = async (): Promise<void> => {
      try {
        await onCreateProject({
          name: trimmedName,
          directories: trimmedDir.length > 0 ? [trimmedDir] : [],
        });
        setName("");
        setDirectory("");
        onOpenChange(false);
      } catch (error) {
        setErrorMessage(error instanceof Error ? error.message : String(error));
      }
    };
    // oxlint-disable-next-line typescript/no-floating-promises -- Handled inside try/catch.
    submitAsync();
  };

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent data-testid="new-project-dialog">
        <DialogHeader>
          <DialogTitle>{t("workspace.newProjectTitle")}</DialogTitle>
          <DialogDescription>
            {t("workspace.newProjectDescription")}
          </DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
          <FieldGroup>
            <Field data-invalid={errorMessage !== null || undefined}>
              <FieldLabel htmlFor={nameId}>
                {t("workspace.projectNameLabel")}
              </FieldLabel>
              <Input
                data-testid="new-project-name-input"
                id={nameId}
                onChange={(event) => {
                  setName(event.target.value);
                }}
                placeholder={t("workspace.projectNamePlaceholder")}
                value={name}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={dirId}>
                {t("workspace.projectDirectoryLabel")}
              </FieldLabel>
              <div className="flex items-center gap-2">
                <Input
                  data-testid="new-project-dir-input"
                  id={dirId}
                  onChange={(event) => {
                    setDirectory(event.target.value);
                  }}
                  placeholder={t("workspace.projectDirectoryPlaceholder")}
                  value={directory}
                />
                {hasDirectoryPicker ? (
                  <Button
                    onClick={() => {
                      // oxlint-disable-next-line typescript/no-floating-promises -- Desktop OS dialog picker.
                      handlePickDirectory();
                    }}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    <HugeiconsIcon
                      aria-hidden="true"
                      data-icon="inline-start"
                      icon={Folder01Icon}
                      strokeWidth={1.75}
                    />
                    {t("workspace.browseDirectory")}
                  </Button>
                ) : null}
              </div>
            </Field>
          </FieldGroup>
          {errorMessage === null ? null : (
            <FieldError>{errorMessage}</FieldError>
          )}
          <DialogFooter>
            <DialogClose
              render={<Button size="sm" type="button" variant="ghost" />}
            >
              {t("addHostDialog.cancel")}
            </DialogClose>
            <Button
              data-testid="new-project-submit"
              disabled={isSubmitting}
              size="sm"
              type="submit"
            >
              {t("workspace.createProjectSubmit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export interface NewThreadDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly projects: readonly Project[];
  readonly defaultProjectId: ProjectId | null;
  readonly isSubmitting: boolean;
  readonly onCreateThread: (input: {
    title: string;
    projectId: ProjectId | null;
  }) => Promise<unknown>;
}

/** Modal dialog for creating a new workspace thread optionally scoped to a project. */
export const NewThreadDialog = ({
  open,
  onOpenChange,
  projects,
  defaultProjectId,
  isSubmitting,
  onCreateThread,
}: NewThreadDialogProps) => {
  const { t } = useTranslation();
  const [title, setTitle] = useState("");
  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    defaultProjectId ?? UNASSIGNED_PROJECT_VALUE
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const titleId = useId();

  useFocusScope("dialog-drawer", open);

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setSelectedProjectId(defaultProjectId ?? UNASSIGNED_PROJECT_VALUE);
      setErrorMessage(null);
    }
    onOpenChange(nextOpen);
  };

  const handleSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedTitle = title.trim();
    if (trimmedTitle.length === 0) {
      setErrorMessage(t("workspace.newThreadTitleRequired"));
      return;
    }
    setErrorMessage(null);
    const matchedProject =
      selectedProjectId === UNASSIGNED_PROJECT_VALUE
        ? null
        : (projects.find((item) => item.id === selectedProjectId)?.id ?? null);

    const submitAsync = async (): Promise<void> => {
      try {
        await onCreateThread({
          title: trimmedTitle,
          projectId: matchedProject,
        });
        setTitle("");
        onOpenChange(false);
      } catch (error) {
        setErrorMessage(error instanceof Error ? error.message : String(error));
      }
    };
    // oxlint-disable-next-line typescript/no-floating-promises -- Handled inside try/catch.
    submitAsync();
  };

  const selectedProjectLabel =
    selectedProjectId === UNASSIGNED_PROJECT_VALUE
      ? t("workspace.unassignedThreads")
      : (projects.find((item) => item.id === selectedProjectId)?.name ??
        t("workspace.unassignedThreads"));

  return (
    <Dialog onOpenChange={handleOpenChange} open={open}>
      <DialogContent data-testid="new-thread-dialog">
        <DialogHeader>
          <DialogTitle>{t("workspace.newThreadTitle")}</DialogTitle>
          <DialogDescription>
            {t("workspace.newThreadDescription")}
          </DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
          <FieldGroup>
            <Field data-invalid={errorMessage !== null || undefined}>
              <FieldLabel htmlFor={titleId}>
                {t("workspace.threadTitleLabel")}
              </FieldLabel>
              <Input
                data-testid="new-thread-title-input"
                id={titleId}
                onChange={(event) => {
                  setTitle(event.target.value);
                }}
                placeholder={t("workspace.threadTitlePlaceholder")}
                value={title}
              />
            </Field>
            <Field>
              <FieldLabel>{t("workspace.threadProjectLabel")}</FieldLabel>
              <Select
                onValueChange={(value) => {
                  if (typeof value === "string") {
                    setSelectedProjectId(value);
                  }
                }}
                value={selectedProjectId}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>{selectedProjectLabel}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value={UNASSIGNED_PROJECT_VALUE}>
                      {t("workspace.unassignedThreads")}
                    </SelectItem>
                    {projects.map((project) => (
                      <SelectItem key={project.id} value={project.id}>
                        {project.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
          </FieldGroup>
          {errorMessage === null ? null : (
            <FieldError>{errorMessage}</FieldError>
          )}
          <DialogFooter>
            <DialogClose
              render={<Button size="sm" type="button" variant="ghost" />}
            >
              {t("addHostDialog.cancel")}
            </DialogClose>
            <Button
              data-testid="new-thread-submit"
              disabled={isSubmitting}
              size="sm"
              type="submit"
            >
              {t("workspace.createThreadSubmit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
