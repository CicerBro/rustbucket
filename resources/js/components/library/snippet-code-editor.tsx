import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { HighlightStyle, LanguageDescription, syntaxHighlighting } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { useEffect, useRef } from 'react';

import { Field, FieldError, FieldTitle } from '@/components/ui/field';
import type { Language } from './items';

const languageConfig = new Compartment();
const accessibility = new Compartment();
const maxLength = 65536;

const editorTheme = EditorView.theme({
    '&': { height: '100%', color: 'var(--foreground)' },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': {
        overflow: 'auto',
        overscrollBehavior: 'contain',
        fontFamily: 'var(--font-mono)',
        fontSize: '0.875rem',
        lineHeight: '1.6',
    },
    '.cm-content': { caretColor: 'var(--foreground)', padding: '0.5rem 0' },
    '.cm-line': { padding: '0 0.75rem' },
    '.cm-gutters': {
        backgroundColor: 'var(--card)',
        color: 'var(--muted-foreground)',
        borderColor: 'var(--border)',
    },
});

const highlightStyle = HighlightStyle.define([
    { tag: [tags.comment, tags.docComment], color: 'light-dark(#555e68, #a5adcb)' },
    { tag: [tags.keyword, tags.modifier, tags.operatorKeyword], color: 'light-dark(#64419b, #c6a0f6)' },
    { tag: [tags.string, tags.special(tags.string), tags.regexp], color: 'light-dark(#286638, #a6da95)' },
    { tag: [tags.number, tags.bool, tags.null, tags.atom], color: 'light-dark(#9c4123, #f5a97f)' },
    { tag: [tags.typeName, tags.className, tags.namespace, tags.labelName], color: 'light-dark(#795410, #eed49f)' },
    {
        tag: [tags.function(tags.variableName), tags.function(tags.propertyName)],
        color: 'light-dark(#2456a2, #8aadf4)',
    },
    { tag: [tags.propertyName, tags.attributeName], color: 'light-dark(#236764, #8bd5ca)' },
    { tag: [tags.tagName, tags.heading, tags.invalid], color: 'light-dark(#a02846, #ed8796)' },
    { tag: [tags.operator, tags.punctuation], color: 'light-dark(#24596b, #91d7e3)' },
]);

interface Props {
    id: string;
    defaultValue: string;
    language: Language | undefined;
    error: string | undefined;
    onChange: () => void;
}

export default function SnippetCodeEditor({ id, defaultValue, language, error, onChange }: Props) {
    const host = useRef<HTMLDivElement>(null);
    const input = useRef<HTMLInputElement>(null);
    const editor = useRef<EditorView | null>(null);
    const labelId = `${id}-label`;
    const errorId = `${id}-error`;

    useEffect(() => {
        if (!host.current || !input.current) return;

        const field = input.current;
        const view = new EditorView({
            parent: host.current,
            doc: defaultValue,
            extensions: [
                languageConfig.of([]),
                accessibility.of([]),
                editorTheme,
                lineNumbers(),
                history(),
                keymap.of([...defaultKeymap, ...historyKeymap]),
                syntaxHighlighting(highlightStyle),
                EditorState.changeFilter.of(
                    (transaction) =>
                        !transaction.docChanged ||
                        transaction.newDoc.length <= maxLength ||
                        transaction.newDoc.length < transaction.startState.doc.length,
                ),
                EditorView.updateListener.of((update) => {
                    if (!update.docChanged) return;
                    field.value = update.state.doc.toString();
                    onChange();
                }),
            ],
        });
        field.value = view.state.doc.toString();
        editor.current = view;

        return () => {
            view.destroy();
            editor.current = null;
        };
    }, [defaultValue, onChange]);

    useEffect(() => {
        editor.current?.dispatch({
            effects: accessibility.reconfigure(
                EditorView.contentAttributes.of({
                    id,
                    'aria-labelledby': labelId,
                    'aria-required': 'true',
                    'aria-invalid': String(Boolean(error)),
                    ...(error ? { 'aria-describedby': errorId } : {}),
                    autocapitalize: 'off',
                    autocorrect: 'off',
                    spellcheck: 'false',
                }),
            ),
        });
    }, [id, labelId, error, errorId, defaultValue, onChange]);

    useEffect(() => {
        const view = editor.current;
        if (!view) return;

        view.dispatch({ effects: languageConfig.reconfigure([]) });
        if (!language || language.token === 'text') return;

        const parser =
            LanguageDescription.matchLanguageName(languages, language.name, false) ??
            language.extensions
                .map((extension) => LanguageDescription.matchFilename(languages, `snippet.${extension}`))
                .find(Boolean);
        let current = true;
        void parser?.load().then(
            (support) => {
                if (current) view.dispatch({ effects: languageConfig.reconfigure(support) });
            },
            () => {
                // The editor remains usable when a language module cannot load.
            },
        );
        return () => {
            current = false;
        };
    }, [language, defaultValue, onChange]);

    return (
        <Field data-invalid={Boolean(error)}>
            <FieldTitle id={labelId}>Source code</FieldTitle>
            <div
                ref={host}
                className="h-[36dvh] min-h-48 resize-y overflow-hidden rounded-md border border-input bg-background focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50"
            />
            <input ref={input} type="hidden" name="content" />
            {error && <FieldError id={errorId}>{error}</FieldError>}
        </Field>
    );
}
