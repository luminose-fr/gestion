import React from 'react';
import { Bold, Italic, List, Heading1, Heading2, Quote, Undo, Redo } from 'lucide-react';

interface MarkdownToolbarProps {
    className?: string;
}

export const MarkdownToolbar: React.FC<MarkdownToolbarProps> = ({ className = "" }) => {
    
    const applyFormat = (command: string, value?: string) => {
        document.execCommand(command, false, value);
        // Le focus reste généralement sur l'élément éditable si on utilise onMouseDown avec preventDefault sur les boutons
    };

    const Button = ({ command, value, icon: Icon, title }: { command: string, value?: string, icon: any, title: string }) => (
        <button 
            onMouseDown={(e) => {
                e.preventDefault(); // Empêche la perte de focus de l'éditeur
                applyFormat(command, value);
            }}
            type="button"
            aria-label={title}
            // Sur l'iPhone, huit touches se partagent la largeur, sur 44 px de haut (25/12/2026).
            className="flex items-center justify-center rounded-md p-1.5 text-second transition-colors hover:bg-actif max-md:h-11 max-md:min-w-0 max-md:flex-1"
            title={title}
        >
            <Icon className="w-4 h-4" />
        </button>
    );

    return (
        <div className={`flex items-center gap-1 border-b border-bord bg-surface p-2 max-md:gap-0 max-md:p-0.5 ${className}`}>
            <Button command="bold" icon={Bold} title="Gras" />
            <Button command="italic" icon={Italic} title="Italique" />
            
            <div className="mx-1 h-4 w-px bg-bord max-md:hidden"></div>
            
            <Button command="formatBlock" value="H1" icon={Heading1} title="Grand Titre" />
            <Button command="formatBlock" value="H2" icon={Heading2} title="Titre Moyen" />
            
            <div className="mx-1 h-4 w-px bg-bord max-md:hidden"></div>
            
            <Button command="insertUnorderedList" icon={List} title="Liste à puces" />
            <Button command="formatBlock" value="BLOCKQUOTE" icon={Quote} title="Citation" />

            <div className="flex-1 max-md:hidden"></div>
            
            <Button command="undo" icon={Undo} title="Annuler" />
            <Button command="redo" icon={Redo} title="Rétablir" />
        </div>
    );
};