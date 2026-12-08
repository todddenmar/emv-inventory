"use client";

import { useEffect, useState } from "react";
import { Pencil, Plus, Trash2, ChevronUp, ChevronDown, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  sortByCreatedOrName,
  type ListSortBy,
} from "@/lib/list-sort";
import type { ProductOption } from "@/types";

interface ProductOptionsEditorProps {
  options: ProductOption[];
  onChange: (options: ProductOption[]) => void;
  disabled?: boolean;
}

function OptionNameInput({
  id,
  value,
  disabled,
  onCommit,
}: {
  id: string;
  value: string;
  disabled?: boolean;
  onCommit: (name: string) => void;
}) {
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  return (
    <Input
      id={id}
      value={draft}
      placeholder="e.g. Size"
      disabled={disabled}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft === value) return;
        onCommit(draft);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

function OptionValueInput({
  disabled,
  onAdd,
}: {
  disabled?: boolean;
  onAdd: (value: string) => void;
}) {
  const [draft, setDraft] = useState("");

  const submit = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    onAdd(trimmed);
    setDraft("");
  };

  return (
    <div className="flex gap-2">
      <Input
        value={draft}
        placeholder="Add value and press Enter"
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          submit();
        }}
      />
      <Button
        type="button"
        variant="secondary"
        disabled={disabled}
        onClick={submit}
      >
        Add
      </Button>
    </div>
  );
}

function EditableOptionValue({
  value,
  disabled,
  existingValues,
  onRename,
  onRemove,
}: {
  value: string;
  disabled?: boolean;
  existingValues: string[];
  onRename: (next: string) => void;
  onRemove: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    if (!editing) setDraft(value);
  }, [editing, value]);

  const commit = () => {
    const trimmed = draft.trim();
    if (!trimmed || trimmed === value) {
      setDraft(value);
      setEditing(false);
      return;
    }
    if (
      existingValues.some(
        (other) =>
          other !== value && other.toLowerCase() === trimmed.toLowerCase()
      )
    ) {
      setDraft(value);
      setEditing(false);
      return;
    }
    onRename(trimmed);
    setEditing(false);
  };

  if (editing) {
    return (
      <div className="flex items-center gap-1">
        <Input
          value={draft}
          disabled={disabled}
          className="h-8 w-36"
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            }
            if (e.key === "Escape") {
              e.preventDefault();
              setDraft(value);
              setEditing(false);
            }
          }}
        />
      </div>
    );
  }

  return (
    <Badge variant="secondary" className="gap-1 pr-1">
      <span>{value}</span>
      <button
        type="button"
        className="rounded-full p-0.5 hover:bg-muted"
        disabled={disabled}
        onClick={() => setEditing(true)}
        aria-label={`Edit ${value}`}
      >
        <Pencil className="h-3 w-3" />
      </button>
      <button
        type="button"
        className="rounded-full p-0.5 hover:bg-muted"
        disabled={disabled}
        onClick={onRemove}
        aria-label={`Remove ${value}`}
      >
        <X className="h-3 w-3" />
      </button>
    </Badge>
  );
}

function OptionValuesBadges({
  optionIndex,
  values,
  sortBy,
  disabled,
  onRename,
  onRemove,
}: {
  optionIndex: number;
  values: string[];
  sortBy: ListSortBy;
  disabled?: boolean;
  onRename: (value: string, next: string) => void;
  onRemove: (value: string) => void;
}) {
  const ordered = sortByCreatedOrName(values, sortBy, (value) => value);

  if (values.length === 0) {
    return (
      <div className="flex flex-wrap gap-2">
        <span className="text-sm text-muted-foreground">No values yet</span>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      {ordered.map((value) => (
        <EditableOptionValue
          key={`${optionIndex}-${value}`}
          value={value}
          disabled={disabled}
          existingValues={values}
          onRename={(next) => onRename(value, next)}
          onRemove={() => onRemove(value)}
        />
      ))}
    </div>
  );
}

export function ProductOptionsEditor({
  options,
  onChange,
  disabled,
}: ProductOptionsEditorProps) {
  const [valuesSortBy, setValuesSortBy] = useState<ListSortBy>("created");

  const addOption = () => {
    onChange([
      ...options,
      { name: "", values: [], position: options.length },
    ]);
  };

  const updateOption = (index: number, patch: Partial<ProductOption>) => {
    onChange(
      options.map((option, i) =>
        i === index ? { ...option, ...patch } : option
      )
    );
  };

  const removeOption = (index: number) => {
    onChange(
      options
        .filter((_, i) => i !== index)
        .map((option, i) => ({ ...option, position: i }))
    );
  };

  const moveOption = (index: number, direction: -1 | 1) => {
    const next = index + direction;
    if (next < 0 || next >= options.length) return;
    const copy = [...options];
    [copy[index], copy[next]] = [copy[next], copy[index]];
    onChange(copy.map((option, i) => ({ ...option, position: i })));
  };

  const addValue = (index: number, value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    const option = options[index];
    if (
      option.values.some((v) => v.toLowerCase() === trimmed.toLowerCase())
    ) {
      return;
    }
    updateOption(index, { values: [...option.values, trimmed] });
  };

  const renameValue = (index: number, oldValue: string, nextValue: string) => {
    const option = options[index];
    updateOption(index, {
      values: option.values.map((value) =>
        value === oldValue ? nextValue : value
      ),
    });
  };

  const removeValue = (index: number, value: string) => {
    const option = options[index];
    updateOption(index, {
      values: option.values.filter((v) => v !== value),
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <Label>Options</Label>
          <p className="text-xs text-muted-foreground">
            e.g. Size, Color — variants are generated from all combinations.
            Use the pencil to rename a value, or X to remove it.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={addOption}
          disabled={disabled}
        >
          <Plus className="mr-1 h-4 w-4" />
          Add option
        </Button>
      </div>

      {options.length === 0 ? (
        <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
          No options — this product will have a single default variant.
        </p>
      ) : (
        <div className="space-y-3">
          {options.map((option, index) => (
            <div
              key={index}
              className="space-y-3 rounded-lg border p-4"
            >
              <div className="flex items-start gap-2">
                <div className="flex-1 space-y-2">
                  <Label htmlFor={`option-name-${index}`}>Option name</Label>
                  <OptionNameInput
                    id={`option-name-${index}`}
                    value={option.name}
                    disabled={disabled}
                    onCommit={(name) => updateOption(index, { name })}
                  />
                </div>
                <div className="flex gap-1 pt-7">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={disabled || index === 0}
                    onClick={() => moveOption(index, -1)}
                    aria-label="Move up"
                  >
                    <ChevronUp className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={disabled || index === options.length - 1}
                    onClick={() => moveOption(index, 1)}
                    aria-label="Move down"
                  >
                    <ChevronDown className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={disabled}
                    onClick={() => removeOption(index)}
                    aria-label="Remove option"
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label>Values</Label>
                  {option.values.length > 1 ? (
                    <Select
                      value={valuesSortBy}
                      onValueChange={(v) =>
                        setValuesSortBy((v as ListSortBy) ?? "created")
                      }
                    >
                      <SelectTrigger className="h-8 w-[10.5rem]">
                        <SelectValue>
                          {(value) =>
                            value === "name"
                              ? "Order: Name"
                              : "Order: Created"
                          }
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="created">Order: Created</SelectItem>
                        <SelectItem value="name">Order: Name</SelectItem>
                      </SelectContent>
                    </Select>
                  ) : null}
                </div>
                <OptionValuesBadges
                  optionIndex={index}
                  values={option.values}
                  sortBy={valuesSortBy}
                  disabled={disabled}
                  onRename={(value, next) => renameValue(index, value, next)}
                  onRemove={(value) => removeValue(index, value)}
                />
                <OptionValueInput
                  disabled={disabled}
                  onAdd={(value) => addValue(index, value)}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
