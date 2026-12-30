
import React, { useMemo, useRef, useState } from 'react';
import { indexMarkdownFiles, resolveLocalMarkdownLink } from '@/utils/markdownLinks';
import { openPublicGitHubRepository, type GitHubWorkspace } from '@/providers/publicGitHub';
import { FileEntry, pickFile, pickFolderWithAccess } from '@/utils/fileSystem';
import FileExplorer from '@/components/FileExplorer';
import FileViewer from '@/components/FileViewer';
import FolderHeader from '@/components/FolderHeader';
import FolderSearch from '@/components/FolderSearch';
import { useToast } from "@/components/ui/use-toast";
import '../styles/markdown.css'; // We'll create this for markdown styling

const Index = () => {
  const [rootDir, setRootDir] = useState<{ name: string, handle?: FileSystemDirectoryHandle } | null>(null);
  const [files, setFiles] = useState<FileEntry[]>([]);
  const markdownFiles = useMemo(() => indexMarkdownFiles(files), [files]);
  const [selectedFile, setSelectedFile] = useState<FileEntry | null>(null);
  const [isExplorerVisible, setIsExplorerVisible] = useState<boolean>(true);
  const [isSearchVisible, setIsSearchVisible] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchTarget, setSearchTarget] = useState<{ path: string; line: number; matchIndex: number } | null>(null);
  const { toast } = useToast();
  const [github, setGitHub] = useState<GitHubWorkspace | null>(null);
  const [openingGitHub, setOpeningGitHub] = useState(false);
  const [fragment, setFragment] = useState<{ value: string } | undefined>();
  const remoteController = useRef<AbortController | null>(null);

  const closeGitHub = () => {
    remoteController.current?.abort();
    remoteController.current = null;
    setGitHub(null);
    setFiles([]);
    setRootDir(null);
    setSelectedFile(null);
    setSearchQuery('');
    setSearchTarget(null);
    setIsSearchVisible(false);
    setFragment(undefined);
  };

  const selectGitHub = async (url: string, ref: string) => {
    setOpeningGitHub(true);
    const controller = new AbortController();
    try {
      const workspace = await openPublicGitHubRepository(url, ref, controller.signal);
      closeGitHub();
      remoteController.current = controller;
      setGitHub(workspace);
      setFiles(workspace.entries);
      setSelectedFile(workspace.initialFile);
      setIsExplorerVisible(true);
      toast({ title: 'Public repository opened', description: `${workspace.name} · ${workspace.ref}` });
    } catch (error) {
      controller.abort();
      throw error;
    } finally {
      setOpeningGitHub(false);
    }
  };


  const selectFolder = async () => {
    try {
      const result = await pickFolderWithAccess();
      if (!result) {
        return;
      }

      closeGitHub();
      setRootDir({ name: result.name, handle: result.handle });
      setFiles(result.entries);
      setSelectedFile(null);
      setIsSearchVisible(false);
      setSearchQuery('');
      setSearchTarget(null);

      toast({
        title: "Folder loaded successfully",
        description: `${result.name} has been loaded with ${result.entries.length} items at the root level.`
      });
    } catch (error) {
      console.error('Error selecting folder:', error);

      // Check if the error is an abort error (user canceled the folder picker)
      if ((error as Error).name !== 'AbortError') {
        toast({
          title: "Failed to load folder",
          description: (error as Error).message || "An unexpected error occurred",
          variant: "destructive"
        });
      }
    }
  };

  const selectFile = async () => {
    try {
      const file = await pickFile();
      if (file) {
        // When picking a single file, we don't have a directory structure
        // So we'll just display that single file
        closeGitHub();
        setSelectedFile(file);
        setFiles([file]); // Add the file to the explorer list
        setRootDir(null); // Clear the root directory since we're not in a folder
        setIsSearchVisible(false);
        setSearchQuery('');
        setSearchTarget(null);

        toast({
          title: "File loaded successfully",
          description: `${file.name} has been loaded.`
        });
      }
    } catch (error) {
      console.error('Error selecting file:', error);

      // Check if the error is an abort error (user canceled the file picker)
      if ((error as Error).name !== 'AbortError') {
        toast({
          title: "Failed to load file",
          description: (error as Error).message || "An unexpected error occurred",
          variant: "destructive"
        });
      }
    }
  };

  const toggleExplorer = () => {
    setIsExplorerVisible(!isExplorerVisible);
  };

  const toggleSearch = () => {
    setIsSearchVisible((visible) => !visible);
    setIsExplorerVisible(true);
  };

  const selectSearchResult = (file: FileEntry, line: number, matchIndex: number) => {
    setSelectedFile(file);
    setFragment(undefined);
    setSearchTarget({ path: file.path, line, matchIndex });
  };

  const isSearchTargetSelected =
    searchTarget !== null &&
    selectedFile !== null &&
    searchTarget.path === selectedFile.path;

  return (
    <div className="h-screen flex flex-col bg-background">
      <FolderHeader
        folderName={rootDir?.name || null}
        isExplorerVisible={isExplorerVisible}
        toggleExplorer={toggleExplorer}
        onSelectFolder={selectFolder}
        onSelectFile={selectFile}
        isSearchVisible={isSearchVisible}
        canSearchFolder={rootDir !== null}
        onToggleSearch={toggleSearch}
        onOpenGitHub={selectGitHub}
        isGitHub={Boolean(github)}
        isOpeningGitHub={openingGitHub}
        onDisconnect={closeGitHub}
      />

      {github && (
        <div className="flex flex-wrap items-center gap-2 px-4 py-2 border-b text-xs text-muted-foreground">
          <a href={github.repoUrl} target="_blank" rel="noopener noreferrer" className="font-medium underline">{github.name}</a>
          <span>{github.ref} · {github.commit.slice(0, 7)}</span>
          <span className="rounded bg-muted px-2 py-1">Public · Read-only</span>
          <span>Markdown files only · Full-text repository search is not yet available</span>
          {selectedFile && <a href={github.getFileUrl(selectedFile.path)} target="_blank" rel="noopener noreferrer" className="ml-auto underline">View on GitHub</a>}
        </div>
      )}
      <div className="flex flex-1 overflow-hidden">
        {isExplorerVisible && (
          <div className={`${isSearchVisible ? 'w-80' : 'w-64'} h-full shrink-0`}>
            {isSearchVisible && rootDir ? (
              <FolderSearch
                files={files}
                query={searchQuery}
                onQueryChange={setSearchQuery}
                onSelectResult={selectSearchResult}
              />
            ) : (
              <FileExplorer
                files={files}
                emptyMessage={github ? "No supported Markdown files found in this revision." : undefined}
                selectedFile={selectedFile}
                onSelectFile={(file) => {
                  setSelectedFile(file);
                  setFragment(undefined);
                  setSearchTarget(null);
                }}
              />
            )}
          </div>
        )}

        <div className="flex-1 h-full overflow-hidden">
          <FileViewer
            key={`${github?.commit ?? 'local'}:${selectedFile?.path ?? 'no-file'}`}
            file={selectedFile}
            fragment={fragment}
            resolveLink={selectedFile ? href => {
              const target = github
                ? github.resolveLink(selectedFile.path, href)
                : rootDir ? resolveLocalMarkdownLink(markdownFiles, selectedFile.path, href, rootDir.handle ? '' : rootDir.name) : undefined;
              return target ? () => {
                setSelectedFile(target.file);
                setSearchTarget(null);
                setFragment(target.fragment ? { value: target.fragment } : undefined);
              } : undefined;
            } : undefined}
            searchQuery={searchQuery}
            searchLine={isSearchTargetSelected ? searchTarget.line : undefined}
            searchMatchIndex={isSearchTargetSelected ? searchTarget.matchIndex : 0}
          />
        </div>
      </div>
    </div>
  );
};

export default Index;
