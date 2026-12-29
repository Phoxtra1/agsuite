import React, { useState, useRef } from "react";
import { Upload, X, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";

interface DriveUploadDropzoneProps {
  isOpen: boolean;
  onClose: () => void;
  onUpload: (files: File[]) => Promise<void>;
}

interface UploadProgressItem {
  id: string;
  name: string;
  size: number;
  status: "queued" | "uploading" | "completed" | "failed";
}

export function DriveUploadDropzone({
  isOpen,
  onClose,
  onUpload,
}: DriveUploadDropzoneProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [uploadQueue, setUploadQueue] = useState<UploadProgressItem[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const processFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const fileArray = Array.from(files);
    const batchId = Date.now();

    const newItems: UploadProgressItem[] = fileArray.map((file, index) => ({
      id: `${file.name}-${batchId}-${index}`,
      name: file.name,
      size: file.size,
      status: "queued",
    }));

    setUploadQueue((previous) => [...newItems, ...previous]);

    // Keep each File paired by its position, not filename (duplicate filenames are valid).
    for (let index = 0; index < fileArray.length; index += 1) {
      const file = fileArray[index];
      const item = newItems[index];

      setUploadQueue((previous) =>
        previous.map((entry) =>
          entry.id === item.id ? { ...entry, status: "uploading" } : entry
        )
      );

      try {
        await onUpload([file]);
        setUploadQueue((previous) =>
          previous.map((entry) =>
            entry.id === item.id ? { ...entry, status: "completed" } : entry
          )
        );
      } catch {
        setUploadQueue((previous) =>
          previous.map((entry) =>
            entry.id === item.id ? { ...entry, status: "failed" } : entry
          )
        );
      }
    }
  };

  const handleDrop = async (event: React.DragEvent) => {
    event.preventDefault();
    setIsDragging(false);
    await processFiles(event.dataTransfer.files);
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const selectedFiles = input.files;
    await processFiles(selectedFiles);
    // Allow the same file to be selected again after a previous upload.
    input.value = "";
  };

  const clearQueue = () => {
    setUploadQueue((previous) => previous.filter((item) => item.status !== "completed"));
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[500px] rounded-3xl p-6">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">Upload Center</DialogTitle>
          <DialogDescription className="text-xs">
            Drag and drop multiple files, or browse your device. Word documents, PDFs, spreadsheets, images and other file types can be stored in the selected folder.
          </DialogDescription>
        </DialogHeader>

        {/* Keep the file input outside the clickable dropzone so its click cannot retrigger the picker. */}
        <input
          type="file"
          ref={fileInputRef}
          onChange={handleFileChange}
          multiple
          className="hidden"
        />

        <div
          onDragOver={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`border-2 border-dashed rounded-2xl p-8 flex flex-col items-center justify-center cursor-pointer transition duration-200 ${
            isDragging
              ? "border-sky-500 bg-sky-500/5 text-sky-500"
              : "border-border hover:border-sky-500/40 hover:bg-card/50 text-muted-foreground"
          }`}
        >
          <Upload className="h-10 w-10 text-sky-500 mb-3" />
          <p className="text-sm font-semibold text-foreground">
            Drag files here, or <span className="text-sky-500">browse files</span>
          </p>
          <p className="text-[11px] mt-1 text-muted-foreground/80">
            All standard file formats are accepted.
          </p>
        </div>

        {uploadQueue.length > 0 && (
          <div className="space-y-3 mt-4 max-h-56 overflow-y-auto pr-1">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Upload Status
              </span>
              <button
                type="button"
                onClick={clearQueue}
                className="text-[11px] hover:underline text-muted-foreground"
              >
                Clear completed
              </button>
            </div>

            <div className="space-y-2">
              {uploadQueue.map((item) => (
                <div key={item.id} className="p-3 bg-muted/40 rounded-xl flex items-center justify-between gap-3 text-xs font-semibold">
                  <span className="truncate text-foreground">{item.name}</span>
                  {item.status === "completed" && (
                    <span className="text-emerald-500 flex items-center gap-1 shrink-0">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Saved
                    </span>
                  )}
                  {item.status === "failed" && (
                    <span className="text-destructive flex items-center gap-1 shrink-0">
                      <AlertCircle className="h-3.5 w-3.5" /> Failed
                    </span>
                  )}
                  {item.status === "uploading" && (
                    <span className="text-sky-500 flex items-center gap-1 shrink-0">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Uploading
                    </span>
                  )}
                  {item.status === "queued" && (
                    <span className="text-muted-foreground shrink-0">Queued</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
