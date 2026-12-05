// 画面で使うアイコン（Material Symbols の Rounded、太さ 400。03_ui_policy.md の「4.」、06_frontend_architecture.md の「8.」）。
// ここで import した SVG だけがアプリに入る。アイコンを足すときは線（<名前>.svg）を足す。
// 塗り（<名前>-fill.svg）は、塗りで出すアイコン（選んでいる左のメニューの項目）だけ足す。
// パッケージに入っていないアイコンがある（auto_awesome・expand_more など。05_frontend_base.md の「2.」）
import addIcon from '@material-symbols/svg-400/rounded/add.svg';
import adminPanelSettingsIcon from '@material-symbols/svg-400/rounded/admin_panel_settings.svg';
import adminPanelSettingsIconFill from '@material-symbols/svg-400/rounded/admin_panel_settings-fill.svg';
import arrowUpwardIcon from '@material-symbols/svg-400/rounded/arrow_upward.svg';
import barChartIcon from '@material-symbols/svg-400/rounded/bar_chart.svg';
import barChartIconFill from '@material-symbols/svg-400/rounded/bar_chart-fill.svg';
import brightnessAutoIcon from '@material-symbols/svg-400/rounded/brightness_auto.svg';
import brushIcon from '@material-symbols/svg-400/rounded/brush.svg';
import brushIconFill from '@material-symbols/svg-400/rounded/brush-fill.svg';
import chatIcon from '@material-symbols/svg-400/rounded/chat.svg';
import chatIconFill from '@material-symbols/svg-400/rounded/chat-fill.svg';
import checkIcon from '@material-symbols/svg-400/rounded/check.svg';
import checkCircleIcon from '@material-symbols/svg-400/rounded/check_circle.svg';
import comicBubbleIcon from '@material-symbols/svg-400/rounded/comic_bubble.svg';
import contentCopyIcon from '@material-symbols/svg-400/rounded/content_copy.svg';
import darkModeIcon from '@material-symbols/svg-400/rounded/dark_mode.svg';
import deleteIcon from '@material-symbols/svg-400/rounded/delete.svg';
import descriptionIcon from '@material-symbols/svg-400/rounded/description.svg';
import downloadIcon from '@material-symbols/svg-400/rounded/download.svg';
import editIcon from '@material-symbols/svg-400/rounded/edit.svg';
import errorIcon from '@material-symbols/svg-400/rounded/error.svg';
import folderIcon from '@material-symbols/svg-400/rounded/folder.svg';
import folderIconFill from '@material-symbols/svg-400/rounded/folder-fill.svg';
import folderOpenIcon from '@material-symbols/svg-400/rounded/folder_open.svg';
import graphicEqIcon from '@material-symbols/svg-400/rounded/graphic_eq.svg';
import graphicEqIconFill from '@material-symbols/svg-400/rounded/graphic_eq-fill.svg';
import groupIcon from '@material-symbols/svg-400/rounded/group.svg';
import groupIconFill from '@material-symbols/svg-400/rounded/group-fill.svg';
import historyIcon from '@material-symbols/svg-400/rounded/history.svg';
import historyIconFill from '@material-symbols/svg-400/rounded/history-fill.svg';
import imageSearchIcon from '@material-symbols/svg-400/rounded/image_search.svg';
import imageSearchIconFill from '@material-symbols/svg-400/rounded/image_search-fill.svg';
import infoIcon from '@material-symbols/svg-400/rounded/info.svg';
import keyboardArrowDownIcon from '@material-symbols/svg-400/rounded/keyboard_arrow_down.svg';
import keyboardArrowUpIcon from '@material-symbols/svg-400/rounded/keyboard_arrow_up.svg';
import lightModeIcon from '@material-symbols/svg-400/rounded/light_mode.svg';
import menuBookIcon from '@material-symbols/svg-400/rounded/menu_book.svg';
import menuBookIconFill from '@material-symbols/svg-400/rounded/menu_book-fill.svg';
import monitorHeartIcon from '@material-symbols/svg-400/rounded/monitor_heart.svg';
import monitorHeartIconFill from '@material-symbols/svg-400/rounded/monitor_heart-fill.svg';
import paletteIcon from '@material-symbols/svg-400/rounded/palette.svg';
import paletteIconFill from '@material-symbols/svg-400/rounded/palette-fill.svg';
import photoLibraryIcon from '@material-symbols/svg-400/rounded/photo_library.svg';
import photoLibraryIconFill from '@material-symbols/svg-400/rounded/photo_library-fill.svg';
import recordVoiceOverIcon from '@material-symbols/svg-400/rounded/record_voice_over.svg';
import recordVoiceOverIconFill from '@material-symbols/svg-400/rounded/record_voice_over-fill.svg';
import refreshIcon from '@material-symbols/svg-400/rounded/refresh.svg';
import restartAltIcon from '@material-symbols/svg-400/rounded/restart_alt.svg';
import smartToyIcon from '@material-symbols/svg-400/rounded/smart_toy.svg';
import smartToyIconFill from '@material-symbols/svg-400/rounded/smart_toy-fill.svg';
import stopIcon from '@material-symbols/svg-400/rounded/stop.svg';
import viewInArIcon from '@material-symbols/svg-400/rounded/view_in_ar.svg';
import viewInArIconFill from '@material-symbols/svg-400/rounded/view_in_ar-fill.svg';
import warningIcon from '@material-symbols/svg-400/rounded/warning.svg';

/** アイコンの SVG のアドレス（線と、左のメニューで使うものだけ塗り） */
type IconSource = {
  outline: string;
  fill?: string;
};

export const ICONS = {
  add: { outline: addIcon },
  admin_panel_settings: { outline: adminPanelSettingsIcon, fill: adminPanelSettingsIconFill },
  arrow_upward: { outline: arrowUpwardIcon },
  bar_chart: { outline: barChartIcon, fill: barChartIconFill },
  brightness_auto: { outline: brightnessAutoIcon },
  brush: { outline: brushIcon, fill: brushIconFill },
  chat: { outline: chatIcon, fill: chatIconFill },
  check: { outline: checkIcon },
  check_circle: { outline: checkCircleIcon },
  comic_bubble: { outline: comicBubbleIcon },
  content_copy: { outline: contentCopyIcon },
  dark_mode: { outline: darkModeIcon },
  delete: { outline: deleteIcon },
  description: { outline: descriptionIcon },
  download: { outline: downloadIcon },
  edit: { outline: editIcon },
  error: { outline: errorIcon },
  folder: { outline: folderIcon, fill: folderIconFill },
  folder_open: { outline: folderOpenIcon },
  graphic_eq: { outline: graphicEqIcon, fill: graphicEqIconFill },
  group: { outline: groupIcon, fill: groupIconFill },
  history: { outline: historyIcon, fill: historyIconFill },
  image_search: { outline: imageSearchIcon, fill: imageSearchIconFill },
  info: { outline: infoIcon },
  keyboard_arrow_down: { outline: keyboardArrowDownIcon },
  keyboard_arrow_up: { outline: keyboardArrowUpIcon },
  light_mode: { outline: lightModeIcon },
  menu_book: { outline: menuBookIcon, fill: menuBookIconFill },
  monitor_heart: { outline: monitorHeartIcon, fill: monitorHeartIconFill },
  palette: { outline: paletteIcon, fill: paletteIconFill },
  photo_library: { outline: photoLibraryIcon, fill: photoLibraryIconFill },
  record_voice_over: { outline: recordVoiceOverIcon, fill: recordVoiceOverIconFill },
  refresh: { outline: refreshIcon },
  restart_alt: { outline: restartAltIcon },
  smart_toy: { outline: smartToyIcon, fill: smartToyIconFill },
  stop: { outline: stopIcon },
  view_in_ar: { outline: viewInArIcon, fill: viewInArIconFill },
  warning: { outline: warningIcon },
} satisfies Record<string, IconSource>;

/** アイコンの名前（Material Symbols の名前） */
export type IconName = keyof typeof ICONS;

/** 塗りの SVG もあるアイコンの名前（左のメニューの項目に使える） */
export type FilledIconName = {
  [K in IconName]: (typeof ICONS)[K] extends { fill: string } ? K : never;
}[IconName];
