import type { StyleProp, ViewStyle } from 'react-native';

export interface ObjectRect {
	top: number;
	left: number;
	width: number;
	height: number;
}

export type CropStyle = 'default' | 'circular';

export type CropOutputFormat = 'jpeg' | 'png';

export type CropRotation = 0 | 90 | 180 | 270;

export interface ImageInfo {
	/** 视觉正向（已按 EXIF 校正）的原图宽度（像素） */
	width: number;
	/** 视觉正向（已按 EXIF 校正）的原图高度（像素） */
	height: number;
	/** 原始 EXIF Orientation 值（1-8） */
	orientation: number;
	/** 适合前端直接展示的预览 URI（大图或非正向 EXIF 会自动降采样并旋正） */
	previewUri: string;
	/** 预览图宽度（像素） */
	previewWidth: number;
	/** 预览图高度（像素） */
	previewHeight: number;
	/** previewUri 是否为本次生成的临时缓存文件 */
	isTempPreview: boolean;
}

export interface ImageInfoOptions {
	/**
	 * 预览图长边像素上限；传 0 表示不生成预览图，仅读取尺寸与 EXIF。
	 * 默认 0（组件内部默认使用 2048）。
	 */
	previewMaxSize?: number;
}

export interface CropImageOptions {
	/** 施加 rotation 后的视觉正向原图像素坐标矩形 */
	rect: ObjectRect;
	/** 顺时针旋转角度（仅支持 90 度倍数），默认 0 */
	rotation?: CropRotation;
	/** 是否将输出裁切为透明背景圆形，默认 false */
	circular?: boolean;
	/** 输出图片格式；circular 为 true 时强制输出 png，否则默认 jpeg */
	format?: CropOutputFormat;
	/** JPEG 压缩质量（0 ~ 1），默认 0.9 */
	quality?: number;
	/** 输出图片长边最大像素（0 或不传表示不额外缩放） */
	maxOutputSize?: number;
}

export interface CropResult {
	uri: string;
	width: number;
	height: number;
}

export interface ImageCropViewInstance {
	/** 执行裁剪并返回裁剪结果；未就绪、防重入或中途卸载/切图时返回 null，裁剪失败则 reject */
	crop: () => Promise<CropResult | null>;
	/** 旋转图片（默认顺时针 +90°） */
	rotate: (delta?: 90 | -90) => void;
	/** 重置缩放、位移、旋转与裁剪框到初始状态 */
	reset: () => void;
}

export interface ImageCropViewProps {
	style?: StyleProp<ViewStyle>;
	/** 待裁剪图片的本地路径或 URI（支持 file://、content:// 与裸路径） */
	fileUri?: string;
	/** 裁剪样式：default 为矩形，circular 为圆形头像（默认 default） */
	cropStyle?: CropStyle;
	/** 锁定宽高比（width / height），不传时 circular 默认 1，default 为自由矩形 */
	aspectRatio?: number;
	/** 初始主体区域（视觉正向原图像素坐标），仅 default 模式生效 */
	objectRect?: ObjectRect;
	/** 输出格式，默认 jpeg；开启 circularClip 时强制输出 png */
	outputFormat?: CropOutputFormat;
	/** JPEG 输出质量（0 ~ 1），默认 0.9 */
	outputQuality?: number;
	/** 输出图片长边像素上限，默认不限制 */
	maxOutputSize?: number;
	/** circular 模式下是否将输出裁成透明圆形 PNG，默认 false（输出 1:1 方形图） */
	circularClip?: boolean;
	/** 预览图降采样长边像素上限，默认 2048 */
	previewMaxSize?: number;
	/** 是否显示三分线网格，默认 default 模式 true，circular 模式拖动时显示 */
	showGrid?: boolean;
	/** 外部暗色遮罩颜色，默认 rgba(0, 0, 0, 0.62) */
	overlayColor?: string;
	/** 裁剪框与角标颜色，默认 #FFFFFF */
	cropFrameColor?: string;
	/** 最小裁剪框边长（pt），默认 64 */
	minCropSize?: number;
	/** 最大缩放倍率，默认 6 */
	maxZoom?: number;
	/** 裁剪工作区距容器四边的安全留白（pt），默认 24 */
	padding?: number;
	/** 图片加载异常回调 */
	onError?: (error: Error) => void;
	/** 图片信息解析完成、画布就绪回调 */
	onReady?: (info: ImageInfo) => void;
}
