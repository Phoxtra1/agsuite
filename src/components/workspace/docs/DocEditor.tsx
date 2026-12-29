import { useEditor, EditorContent } from "@tiptap/react";
import { NodeSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import StarterKit from "@tiptap/starter-kit";
import Paragraph from "@tiptap/extension-paragraph";
import Underline from "@tiptap/extension-underline";
import Link from "@tiptap/extension-link";
import Image from "@tiptap/extension-image";
import { Table } from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableCell from "@tiptap/extension-table-cell";
import TableHeader from "@tiptap/extension-table-header";
import TextAlign from "@tiptap/extension-text-align";
import { TextStyle } from "@tiptap/extension-text-style";
import Color from "@tiptap/extension-color";
import Highlight from "@tiptap/extension-highlight";
import Placeholder from "@tiptap/extension-placeholder";
import { IntelligenceTag } from "./IntelligenceTagExtension";
import FontFamily from "@tiptap/extension-font-family";
import Superscript from "@tiptap/extension-superscript";
import Subscript from "@tiptap/extension-subscript";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import CharacterCount from "@tiptap/extension-character-count";
import type { Editor } from "@tiptap/react";

function selectImageAtPosition(view: EditorView, imagePosition: number): boolean {
  const imageNode = view.state.doc.nodeAt(imagePosition);
  if (!imageNode || imageNode.type.name !== "image") return false;

  const selection = view.state.selection;
  if (!(selection instanceof NodeSelection) || selection.from !== imagePosition) {
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, imagePosition)));
  }
  return true;
}

function selectImageAtEvent(view: EditorView, event: MouseEvent): boolean {
  const target = event.target as HTMLElement | null;
  const image = target?.closest?.("img");
  if (!image) return false;

  try {
    const domPosition = view.posAtDOM(image, 0);
    const mappedPosition = [domPosition, domPosition - 1, domPosition + 1].find(
      (position) => position >= 0 && view.state.doc.nodeAt(position)?.type.name === "image",
    );
    if (mappedPosition !== undefined) return selectImageAtPosition(view, mappedPosition);
  } catch {
    // Use the hit-tested document position if the DOM mapping is unavailable.
  }

  const hitPosition = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
  if (hitPosition === undefined) return false;
  const imagePosition = [hitPosition, hitPosition - 1, hitPosition + 1].find(
    (position) => position >= 0 && view.state.doc.nodeAt(position)?.type.name === "image",
  );
  return imagePosition === undefined ? false : selectImageAtPosition(view, imagePosition);
}

const CustomImage = Image.extend({
  // Images behave as selectable, draggable document objects in the editor.
  selectable: true,
  draggable: true,
  addAttributes() {
    return {
      ...this.parent?.(),
      style: {
        default: null,
        parseHTML: (element) => element.getAttribute("style"),
        renderHTML: (attributes) => {
          if (!attributes.style) return {};
          return { style: attributes.style };
        },
      },
      width: {
        default: null,
        parseHTML: (element) => element.getAttribute("width"),
        renderHTML: (attributes) => {
          if (!attributes.width) return {};
          return { width: attributes.width };
        },
      },
      height: {
        default: null,
        parseHTML: (element) => element.getAttribute("height"),
        renderHTML: (attributes) => {
          if (!attributes.height) return {};
          return { height: attributes.height };
        },
      },
    };
  },
});

export function useDocEditor(opts: {
  initialContent: any;
  editable?: boolean;
  onUpdate?: (editor: Editor) => void;
  onDoubleClickImage?: () => void;
}) {
  return useEditor({
    extensions: [
      StarterKit.configure({ paragraph: false }),
      Paragraph.extend({
        addAttributes() {
          return {
            ...this.parent?.(),
            pageContinuation: {
              default: false,
              parseHTML: (element) => element.getAttribute("data-page-continuation") === "true",
              renderHTML: (attributes) =>
                attributes.pageContinuation ? { "data-page-continuation": "true" } : {},
            },
          };
        },
      }),
      Underline,
      Link.configure({ openOnClick: false, autolink: true, HTMLAttributes: { class: "doc-link" } }),
      CustomImage.configure({ inline: true, HTMLAttributes: { class: "doc-img" } }),
      Table.configure({ resizable: true }),
      TableRow,
      TableCell,
      TableHeader,
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      TextStyle,
      Color,
      Highlight.configure({ multicolor: false }),
      Placeholder.configure({ placeholder: "Start writing… use the toolbar to structure your intelligence." }),
      IntelligenceTag,
      FontFamily,
      Superscript,
      Subscript,
      TaskList,
      TaskItem.configure({ nested: true }),
      CharacterCount,
    ],
    content: opts.initialContent,
    editable: opts.editable ?? true,
    onUpdate: ({ editor }) => opts.onUpdate?.(editor),
    editorProps: {
      // Use ProseMirror's exact node position when the image itself is clicked.
      // This is more reliable than inferring the position from the nested DOM.
      handleClickOn: (view, _position, node, nodePosition) => {
        if (node.type.name !== "image") return false;
        return selectImageAtPosition(view, nodePosition);
      },
      // Keep a DOM-hit-test fallback for browsers that target a nested image
      // wrapper rather than the ProseMirror node directly.
      handleClick: (view, _position, event) => selectImageAtEvent(view, event),
      handleDOMEvents: {
        dblclick: (view, event) => {
          const selectedImage = selectImageAtEvent(view, event);
          if (selectedImage) opts.onDoubleClickImage?.();
          return selectedImage;
        },
      },
    },
  });
}

export function EditorSurface({ editor }: { editor: Editor | null }) {
  return (
    <div className="doc-canvas mx-auto bg-transparent border-0 rounded-none shadow-none">
      <EditorContent editor={editor} />
    </div>
  );
}
