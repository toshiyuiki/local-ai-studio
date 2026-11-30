import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ProjectFeatureViewProps } from '../../components/ProjectFeatureView';
import { useProjectOutletContext } from '../../layouts/ProjectLayout/projectOutletContext';
import {
  projectLibraryImageOriginalUrl,
  searchImages,
} from '../../services/imageSearch/imageSearchApi';
import {
  NO_IMAGE_LIBRARY_MESSAGE,
  chooseImageLibrary,
  imageLibraryOptions,
  toImageLibraryId,
} from '../../services/imageSearch/librarySelection';
import type {
  ImageSearchMode,
  ImageSearchRequest,
  ImageSearchResponse,
} from '../../services/imageSearch/types';
import {
  IMAGE_FILE_ACCEPT,
  checkImageFile,
  readFileAsBase64,
} from '../../services/images/imageFile';
import { FEATURE_DISABLED_MESSAGE, featureInfo } from '../../services/projects/features';
import { projectQueryKeys } from '../../services/projects/queryKeys';
import type { ImageSearchViewProps } from './ImageSearchView';
import {
  DEFAULT_MODE,
  EMPTY_RESULTS_MESSAGE,
  IMAGE_READ_ERROR_MESSAGE,
  IMAGE_SEARCH_LIMIT,
  MODE_OPTIONS,
  imageDataUrl,
  imageProblemMessage,
  toResultItem,
  toResultSummary,
  toSearchErrorAction,
} from './imageSearchModel';

/** 問い合わせの画像（読み込んだもの。保存はしない） */
type QueryImage = {
  name: string;
  /** 送る値（base64） */
  base64: string;
  /** プレビューのアドレス（data URL） */
  previewUrl: string;
};

/** 検索の結果（どのライブラリで検索したか） */
type SearchOutcome = {
  libraryId: number;
  response: ImageSearchResponse;
};

/**
 * 古くなった処理の結果を捨てるための目印。
 * 処理を始めるときに新しく作って状態に入れ、終わったときに状態のものと同じときだけ結果を反映する
 */
type Token = object;

/** 画面の状態（ほかのプロジェクトへ移ったら、まとめて捨てる） */
type ImageSearchUiState = {
  /** 選んだライブラリ（選んでいなければ null） */
  libraryChoice: number | null;
  mode: ImageSearchMode;
  /** 読み込んだ問い合わせの画像（選んでいない・確認に通らない・読み込み中は null） */
  image: QueryImage | null;
  /** 画像の欄の下に出すエラー */
  imageError: string | null;
  /** 画像の読み込みの目印（画像を選び直したら、前の読み込みの結果を捨てる） */
  imageToken: Token;
  /** 今のライブラリ・画像で検索したか（種類を切り替えたときに、検索し直すか） */
  searched: boolean;
  /** 検索の目印（ライブラリ・画像を変えた・検索し直したら、前の検索の結果を捨てる） */
  searchToken: Token;
  outcome: SearchOutcome | null;
  searchError: string | null;
  /** 元の画像を大きく表示している結果の画像 */
  previewId: number | null;
};

function initialUi(): ImageSearchUiState {
  return {
    libraryChoice: null,
    mode: DEFAULT_MODE,
    image: null,
    imageError: null,
    imageToken: {},
    searched: false,
    searchToken: {},
    outcome: null,
    searchError: null,
    previewId: null,
  };
}

/** ライブラリ・画像を変えたときに、前の結果・エラーを消す（実行中の検索の結果も捨てる） */
function clearedResult(): Partial<ImageSearchUiState> {
  return { searched: false, searchToken: {}, outcome: null, searchError: null, previewId: null };
}

export type ImageSearchPresenter = {
  /** 画像検索が無効なプロジェクトのときの表示。有効なら null */
  disabledViewProps: ProjectFeatureViewProps | null;
  viewProps: ImageSearchViewProps;
};

// 画像検索の画面の Presenter（16_screen_image_search.md の「4.」）。
// 条件（ライブラリ・検索の種類・画像）と、検索・結果・元の画像のダイアログを扱う。
// 画面での確認は表示のためだけで、メンバー・機能・ライブラリの割り当て・画像の形式はサーバーが確かめる
export function useImageSearchPresenter(): ImageSearchPresenter {
  const { project } = useProjectOutletContext();
  const projectId = project.id;
  const enabled = project.features.image_search;
  const libraries = project.image_libraries;
  const queryClient = useQueryClient();

  const [ui, setUi] = useState<ImageSearchUiState>(initialUi);

  /** 画面の状態の一部を変える */
  function patchUi(patch: Partial<ImageSearchUiState>) {
    setUi((state) => ({ ...state, ...patch }));
  }

  // ほかのプロジェクトへ移ったら、条件・結果を捨てる（実行中の読み込み・検索の結果も捨てる）
  const [scopeProjectId, setScopeProjectId] = useState(projectId);
  if (scopeProjectId !== projectId) {
    setScopeProjectId(projectId);
    setUi(initialUi());
  }

  const library = chooseImageLibrary(libraries, ui.libraryChoice);
  // 選ばれているライブラリが変わったら（選び直した・割り当てを外されて残りが選ばれたなど）、
  // 前の結果・エラーと「検索したか」を消す（種類を切り替えたときに、別のライブラリで検索し直さないため）
  const libraryId = library?.id ?? null;
  const [scopeLibraryId, setScopeLibraryId] = useState(libraryId);
  if (scopeLibraryId !== libraryId) {
    setScopeLibraryId(libraryId);
    patchUi(clearedResult());
  }
  // 結果は、検索したライブラリが今も選ばれているときだけ出す（上の消す処理が反映される前の描画のため）
  const outcome = ui.outcome && libraryId === ui.outcome.libraryId ? ui.outcome : null;

  const searchMutation = useMutation({
    mutationFn: (request: ImageSearchRequest) => searchImages(projectId, request),
  });
  // 前の検索の結果を捨てたあとも、そのリクエストが終わるまでは「検索中」にして押せなくする
  // （image-embedder は 1 件ずつ処理するため、同時のリクエストを増やさない）
  const searching = searchMutation.isPending;

  /** 今のライブラリ・画像で検索する */
  function search(mode: ImageSearchMode) {
    if (library === null || ui.image === null) return;
    const token: Token = {};
    const libraryId = library.id;
    patchUi({
      searched: true,
      searchToken: token,
      outcome: null,
      searchError: null,
      previewId: null,
    });
    searchMutation.mutate(
      { library_id: libraryId, mode, image: ui.image.base64, limit: IMAGE_SEARCH_LIMIT },
      {
        onSuccess: (response) => {
          setUi((state) =>
            state.searchToken === token ? { ...state, outcome: { libraryId, response } } : state,
          );
        },
        onError: (error) => {
          const action = toSearchErrorAction(error);
          if (action.refetchProject) {
            void queryClient.invalidateQueries({ queryKey: projectQueryKeys.detail(projectId) });
          }
          setUi((state) =>
            state.searchToken === token ? { ...state, searchError: action.message } : state,
          );
        },
      },
    );
  }

  function selectImage(files: File[]) {
    const file = files[0];
    if (!file) return;
    const token: Token = {};
    const problem = checkImageFile(file);
    patchUi({
      ...clearedResult(),
      image: null,
      imageError: problem ? imageProblemMessage(problem) : null,
      imageToken: token,
    });
    if (problem) return;
    readFileAsBase64(file).then(
      (base64) => {
        const image: QueryImage = {
          name: file.name,
          base64,
          previewUrl: imageDataUrl(file, base64),
        };
        setUi((state) => (state.imageToken === token ? { ...state, image } : state));
      },
      () => {
        setUi((state) =>
          state.imageToken === token ? { ...state, imageError: IMAGE_READ_ERROR_MESSAGE } : state,
        );
      },
    );
  }

  function changeMode(mode: ImageSearchMode) {
    // 検索中は切り替えない（View でも押せなくしている。同時に 2 つの検索を送らないため）
    if (mode === ui.mode || searching) return;
    patchUi({ mode });
    // 検索したあとなら、同じ画像で検索し直す（画像を選び直さなくてよい）
    if (ui.searched) search(mode);
  }

  const title = featureInfo('image_search').label;
  const previewItem =
    outcome && ui.previewId !== null
      ? outcome.response.results.find((result) => result.image_id === ui.previewId)
      : undefined;

  return {
    disabledViewProps: enabled ? null : { title, message: FEATURE_DISABLED_MESSAGE },
    viewProps: {
      title,
      form:
        libraries.length > 0
          ? {
              libraryOptions: imageLibraryOptions(libraries, library),
              libraryValue: library ? String(library.id) : '',
              onLibraryChange: (value) => {
                const id = toImageLibraryId(value);
                if (id === library?.id) return;
                patchUi({ ...clearedResult(), libraryChoice: id });
              },
              modeOptions: MODE_OPTIONS,
              mode: ui.mode,
              onModeChange: changeMode,
              image: {
                accept: IMAGE_FILE_ACCEPT,
                previewUrl: ui.image?.previewUrl ?? null,
                name: ui.image?.name ?? null,
                error: ui.imageError,
                onFilesSelected: selectImage,
              },
              canSearch: library !== null && ui.image !== null,
              searching,
              onSubmit: () => {
                if (!searching) search(ui.mode);
              },
            }
          : null,
      formUnavailableMessage: NO_IMAGE_LIBRARY_MESSAGE,
      searchError: ui.searchError,
      results: outcome
        ? {
            summary: toResultSummary(outcome.response),
            items: outcome.response.results.map((result, index) =>
              toResultItem(projectId, result, index),
            ),
            emptyMessage: outcome.response.searched_count === 0 ? EMPTY_RESULTS_MESSAGE : null,
            onPreview: (imageId) => patchUi({ previewId: imageId }),
          }
        : null,
      preview:
        previewItem && ui.image
          ? {
              name: previewItem.name,
              originalUrl: projectLibraryImageOriginalUrl(projectId, previewItem.image_id),
              queryUrl: ui.image.previewUrl,
              onClose: () => patchUi({ previewId: null }),
            }
          : null,
    },
  };
}
