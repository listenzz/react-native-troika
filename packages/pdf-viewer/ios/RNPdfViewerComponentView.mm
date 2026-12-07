#import "RNPdfViewerComponentView.h"

#import <PDFKit/PDFKit.h>

#import <react/renderer/components/pdfviewer/ComponentDescriptors.h>
#import <react/renderer/components/pdfviewer/EventEmitters.h>
#import <react/renderer/components/pdfviewer/Props.h>
#import <react/renderer/components/pdfviewer/RCTComponentViewHelpers.h>

#import <React/RCTConversions.h>

#include <cmath>

using namespace facebook::react;

static constexpr CGFloat kMinZoomLimit = 0.5;
static constexpr CGFloat kMaxZoomLimit = 12.0;
static constexpr CGFloat kDoubleTapTargetZoom = 2.5;

@interface RNPdfViewerComponentView () <RCTPdfViewerViewProtocol, UIGestureRecognizerDelegate>
@end

@implementation RNPdfViewerComponentView {
    PDFView *_pdfView;
    UITapGestureRecognizer *_doubleTapRecognizer;
    dispatch_queue_t _loadQueue;

    // Props state
    NSString *_source;
    NSString *_loadedSource;
    CGFloat _pageSpacing;
    CGFloat _minZoom;
    CGFloat _maxZoom;
    BOOL _singlePage;
    NSInteger _initialPage;
    BOOL _showsVerticalScrollIndicator;

    // Document & layout state
    NSInteger _loadGeneration;
    NSInteger _navigationGeneration;
    CGFloat _maxPageWidthPt;
    CGFloat _fitScale;
    CGSize _fittedBoundsSize;
    NSInteger _pendingScrollPage;
    NSInteger _lastReportedPage;
    CGFloat _lastReportedScale;
    BOOL _hasFittedCurrentDocument;
    BOOL _suppressEvents;

    // Pending reading-position restoration across layout-changing prop updates
    BOOL _hasPendingRestore;
    PDFPage *_pendingRestorePage;
    CGPoint _pendingRestorePoint;
    BOOL _pendingRestoreAtTop;
    BOOL _pendingRestoreFromSinglePage;
}

+ (void)load {
    [super load];
}

+ (ComponentDescriptorProvider)componentDescriptorProvider {
    return concreteComponentDescriptorProvider<PdfViewerComponentDescriptor>();
}

+ (BOOL)shouldBeRecycled {
    return NO;
}

- (instancetype)initWithFrame:(CGRect)frame {
    if (self = [super initWithFrame:frame]) {
        static const auto defaultProps = std::make_shared<const PdfViewerProps>();
        _props = defaultProps;

        _pageSpacing = 0;
        _minZoom = 1.0;
        _maxZoom = 5.0;
        _singlePage = NO;
        _initialPage = 0;
        _showsVerticalScrollIndicator = YES;
        _loadGeneration = 0;
        _navigationGeneration = 0;
        _maxPageWidthPt = 0;
        _fitScale = 1.0;
        _fittedBoundsSize = CGSizeZero;
        _pendingScrollPage = -1;
        _lastReportedPage = -1;
        _lastReportedScale = -1.0;
        _hasFittedCurrentDocument = NO;
        _suppressEvents = NO;
        _hasPendingRestore = NO;
        _pendingRestorePage = nil;
        _pendingRestorePoint = CGPointZero;
        _pendingRestoreAtTop = NO;
        _pendingRestoreFromSinglePage = NO;

        _loadQueue = dispatch_queue_create("com.sdcx.pdfviewer.loader", DISPATCH_QUEUE_SERIAL);

        _pdfView = [[PDFView alloc] initWithFrame:self.bounds];
        _pdfView.backgroundColor = UIColor.clearColor;
        _pdfView.displayDirection = kPDFDisplayDirectionVertical;
        _pdfView.displayMode = kPDFDisplaySinglePageContinuous;
        _pdfView.displaysPageBreaks = YES;
        _pdfView.pageBreakMargins = UIEdgeInsetsZero;
        _pdfView.autoScales = NO;
        if (@available(iOS 12.0, *)) {
            _pdfView.pageShadowsEnabled = NO;
        }
        [self addSubview:_pdfView];

        _doubleTapRecognizer = [[UITapGestureRecognizer alloc] initWithTarget:self action:@selector(handleDoubleTap:)];
        _doubleTapRecognizer.numberOfTapsRequired = 2;
        _doubleTapRecognizer.delegate = self;
        [_pdfView addGestureRecognizer:_doubleTapRecognizer];

        // Per-instance observers scoped strictly to this view's PDFView
        [NSNotificationCenter.defaultCenter addObserver:self
                                               selector:@selector(handlePageChangedNotification:)
                                                   name:PDFViewPageChangedNotification
                                                 object:_pdfView];
        [NSNotificationCenter.defaultCenter addObserver:self
                                               selector:@selector(handleScaleChangedNotification:)
                                                   name:PDFViewScaleChangedNotification
                                                 object:_pdfView];

        [self configureInternalScrollView];
    }
    return self;
}

- (void)dealloc {
    _loadGeneration += 1;
    [NSNotificationCenter.defaultCenter removeObserver:self name:PDFViewPageChangedNotification object:_pdfView];
    [NSNotificationCenter.defaultCenter removeObserver:self name:PDFViewScaleChangedNotification object:_pdfView];
}

#pragma mark - Fabric Props & Commands

- (const PdfViewerEventEmitter &)eventEmitter {
    return static_cast<const PdfViewerEventEmitter &>(*_eventEmitter);
}

- (void)updateProps:(const Props::Shared &)props oldProps:(const Props::Shared &)oldProps {
    const auto &oldViewProps = *std::static_pointer_cast<const PdfViewerProps>(_props);
    const auto &newViewProps = *std::static_pointer_cast<const PdfViewerProps>(props);

    BOOL sourceChanged = (oldViewProps.source != newViewProps.source);
    BOOL layoutChanged = NO;
    BOOL zoomBoundsChanged = NO;

    if (sourceChanged) {
        _source = RCTNSStringFromStringNilIfEmpty(newViewProps.source);
    }

    CGFloat rawSpacing = (CGFloat)newViewProps.pageSpacing;
    CGFloat nextSpacing = std::isfinite(rawSpacing) ? MAX(0.0, rawSpacing) : 0.0;
    if (std::fabs(nextSpacing - _pageSpacing) > 0.01) {
        layoutChanged = YES;
    }

    CGFloat rawMinZoom = (CGFloat)newViewProps.minZoom;
    CGFloat rawMaxZoom = (CGFloat)newViewProps.maxZoom;
    CGFloat nextMinZoom = std::isfinite(rawMinZoom)
        ? MAX(kMinZoomLimit, MIN(kMaxZoomLimit, rawMinZoom))
        : 1.0;
    CGFloat nextMaxZoom = std::isfinite(rawMaxZoom)
        ? MAX(nextMinZoom, MIN(kMaxZoomLimit, rawMaxZoom))
        : MAX(nextMinZoom, 5.0);
    if (std::fabs(nextMinZoom - _minZoom) > 0.001 || std::fabs(nextMaxZoom - _maxZoom) > 0.001) {
        zoomBoundsChanged = YES;
    }

    BOOL nextSinglePage = newViewProps.singlePage;
    if (nextSinglePage != _singlePage) {
        layoutChanged = YES;
    }

    // Capture reading anchor BEFORE mutating display mode / page spacing on an active document
    if (!sourceChanged && layoutChanged && !_hasPendingRestore && _pdfView.document != nil && _hasFittedCurrentDocument) {
        PDFPage *anchorPage = nil;
        CGPoint anchorPoint = CGPointZero;
        BOOL anchorAtTop = NO;
        BOOL fromSinglePage = NO;
        if ([self captureAnchorPage:&anchorPage pagePoint:&anchorPoint atTop:&anchorAtTop fromSinglePage:&fromSinglePage]) {
            _hasPendingRestore = YES;
            _pendingRestorePage = anchorPage;
            _pendingRestorePoint = anchorPoint;
            _pendingRestoreAtTop = anchorAtTop;
            _pendingRestoreFromSinglePage = fromSinglePage;
        }
    }

    _pageSpacing = nextSpacing;
    _minZoom = nextMinZoom;
    _maxZoom = nextMaxZoom;
    _singlePage = nextSinglePage;
    _initialPage = MAX(0, (NSInteger)newViewProps.initialPage);

    if (newViewProps.showsVerticalScrollIndicator != _showsVerticalScrollIndicator) {
        _showsVerticalScrollIndicator = newViewProps.showsVerticalScrollIndicator;
        [self configureInternalScrollView];
    }

    [super updateProps:props oldProps:oldProps];

    if (sourceChanged) {
        [self loadDocumentFromSource:_source];
    } else if (layoutChanged) {
        _navigationGeneration += 1;
        _suppressEvents = YES;
        [self applyDisplayConfiguration];
        _suppressEvents = NO;
        _fittedBoundsSize = CGSizeZero;
        [self setNeedsLayout];
    } else if (zoomBoundsChanged && _pdfView.document != nil && _hasFittedCurrentDocument) {
        [self applyZoomLimitsForCurrentFitScale];
    }
}

- (void)handleCommand:(const NSString *)commandName args:(const NSArray *)args {
    RCTPdfViewerHandleCommand(self, commandName, args);
}

- (void)scrollToPage:(NSInteger)page animated:(BOOL)animated {
    NSInteger clamped = MAX(0, page);
    _navigationGeneration += 1;
    if (_pdfView.document == nil || !_hasFittedCurrentDocument) {
        _pendingScrollPage = clamped;
        return;
    }
    [self navigateToPage:clamped animated:animated];
}

- (void)setZoom:(float)scale animated:(BOOL)animated {
    if (!std::isfinite(scale) || _pdfView.document == nil || !_hasFittedCurrentDocument || _fitScale <= 0) {
        return;
    }
    _navigationGeneration += 1;
    CGFloat clamped = MAX(_minZoom, MIN(_maxZoom, (CGFloat)scale));
    CGFloat targetFactor = _fitScale * clamped;
    if (std::fabs(targetFactor - _pdfView.scaleFactor) < 0.0005) {
        [self emitScaleIfChanged];
        return;
    }
    if (animated) {
        NSInteger gen = _loadGeneration;
        __weak RNPdfViewerComponentView *weakSelf = self;
        [UIView animateWithDuration:0.24
                              delay:0
                            options:UIViewAnimationOptionCurveEaseOut | UIViewAnimationOptionBeginFromCurrentState
                         animations:^{
                             __strong RNPdfViewerComponentView *strongSelf = weakSelf;
                             if (!strongSelf || strongSelf->_loadGeneration != gen || strongSelf->_pdfView.document == nil) {
                                 return;
                             }
                             strongSelf->_pdfView.scaleFactor = targetFactor;
                         }
                         completion:^(BOOL finished) {
                             __strong RNPdfViewerComponentView *strongSelf = weakSelf;
                             if (!strongSelf || strongSelf->_loadGeneration != gen) {
                                 return;
                             }
                             [strongSelf emitScaleIfChanged];
                         }];
    } else {
        _pdfView.scaleFactor = targetFactor;
        [self emitScaleIfChanged];
    }
}

#pragma mark - Document Loading

- (void)loadDocumentFromSource:(nullable NSString *)source {
    if ((_loadedSource == nil && source == nil) ||
        (_loadedSource != nil && source != nil && [_loadedSource isEqualToString:source])) {
        return;
    }

    _loadedSource = [source copy];
    _loadGeneration += 1;
    _navigationGeneration += 1;
    NSInteger gen = _loadGeneration;

    _suppressEvents = YES;
    _pdfView.document = nil;
    _suppressEvents = NO;

    _maxPageWidthPt = 0;
    _fitScale = 1.0;
    _fittedBoundsSize = CGSizeZero;
    _hasFittedCurrentDocument = NO;
    _pendingScrollPage = -1;
    _hasPendingRestore = NO;
    _pendingRestorePage = nil;
    _lastReportedPage = -1;
    _lastReportedScale = -1.0;

    NSString *trimmedSource = [source stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    if (trimmedSource.length == 0) {
        return;
    }

    NSString *requestedSource = [trimmedSource copy];
    NSInteger targetInitialPage = _initialPage;
    __weak RNPdfViewerComponentView *weakSelf = self;

    dispatch_async(_loadQueue, ^{
        NSURL *fileURL = [RNPdfViewerComponentView resolveLocalURLFromSource:requestedSource];
        if (!fileURL || !fileURL.isFileURL) {
            [weakSelf emitErrorOnMainForGeneration:gen code:@"INVALID_URI" message:@"Invalid PDF file path or URI"];
            return;
        }

        BOOL isDir = NO;
        BOOL exists = [NSFileManager.defaultManager fileExistsAtPath:fileURL.path isDirectory:&isDir];
        if (!exists || isDir) {
            [weakSelf emitErrorOnMainForGeneration:gen
                                              code:@"FILE_NOT_FOUND"
                                           message:[NSString stringWithFormat:@"PDF file not found: %@", fileURL.path]];
            return;
        }

        if (![NSFileManager.defaultManager isReadableFileAtPath:fileURL.path]) {
            [weakSelf emitErrorOnMainForGeneration:gen
                                              code:@"IO_ERROR"
                                           message:[NSString stringWithFormat:@"PDF file is not readable: %@", fileURL.path]];
            return;
        }

        PDFDocument *document = [[PDFDocument alloc] initWithURL:fileURL];
        if (!document) {
            [weakSelf emitErrorOnMainForGeneration:gen code:@"INVALID_PDF" message:@"Failed to parse PDF document"];
            return;
        }

        if (document.isLocked) {
            [weakSelf emitErrorOnMainForGeneration:gen code:@"PASSWORD_PROTECTED" message:@"PDF document is password protected"];
            return;
        }

        NSUInteger pageCount = document.pageCount;
        if (pageCount == 0) {
            [weakSelf emitErrorOnMainForGeneration:gen code:@"EMPTY_PDF" message:@"PDF document has zero pages"];
            return;
        }

        CGFloat maxWidth = 0;
        for (NSUInteger i = 0; i < pageCount; i++) {
            PDFPage *page = [document pageAtIndex:i];
            if (!page) continue;
            CGSize sz = [RNPdfViewerComponentView effectivePageSize:page];
            if (sz.width > maxWidth) {
                maxWidth = sz.width;
            }
        }

        NSUInteger firstIdx = (NSUInteger)MIN((NSInteger)pageCount - 1, MAX(0, targetInitialPage));
        PDFPage *firstPage = [document pageAtIndex:firstIdx] ?: [document pageAtIndex:0];
        CGSize firstSize = firstPage ? [RNPdfViewerComponentView effectivePageSize:firstPage] : CGSizeZero;

        dispatch_async(dispatch_get_main_queue(), ^{
            __strong RNPdfViewerComponentView *strongSelf = weakSelf;
            if (!strongSelf || strongSelf->_loadGeneration != gen) {
                return;
            }
            strongSelf->_maxPageWidthPt = maxWidth > 0 ? maxWidth : firstSize.width;
            strongSelf->_suppressEvents = YES;
            [strongSelf applyDisplayConfiguration];
            strongSelf->_pdfView.document = document;
            [strongSelf configureInternalScrollView];
            strongSelf->_fittedBoundsSize = CGSizeZero;
            strongSelf->_hasFittedCurrentDocument = NO;

            // Emit onLoadComplete BEFORE initial onScaleChange / onPageChange
            if (strongSelf->_eventEmitter) {
                PdfViewerEventEmitter::OnLoadComplete payload{};
                payload.pageCount = (int)pageCount;
                payload.pageWidth = (float)firstSize.width;
                payload.pageHeight = (float)firstSize.height;
                strongSelf.eventEmitter.onLoadComplete(payload);
            }

            strongSelf->_suppressEvents = NO;
            [strongSelf setNeedsLayout];
            [strongSelf layoutIfNeeded];
        });
    });
}

+ (BOOL)hasNonFileUriScheme:(NSString *)str {
    NSRange colonRange = [str rangeOfString:@":"];
    if (colonRange.location == NSNotFound || colonRange.location == 0) {
        return NO;
    }
    unichar first = [str characterAtIndex:0];
    if (!((first >= 'a' && first <= 'z') || (first >= 'A' && first <= 'Z'))) {
        return NO;
    }
    for (NSUInteger i = 1; i < colonRange.location; i++) {
        unichar c = [str characterAtIndex:i];
        BOOL valid = (c >= 'a' && c <= 'z') ||
                     (c >= 'A' && c <= 'Z') ||
                     (c >= '0' && c <= '9') ||
                     c == '+' || c == '-' || c == '.';
        if (!valid) {
            return NO;
        }
    }
    NSString *scheme = [[str substringToIndex:colonRange.location] lowercaseString];
    return ![scheme isEqualToString:@"file"];
}

+ (nullable NSURL *)resolveLocalURLFromSource:(NSString *)source {
    NSString *trimmed = [source stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    if (trimmed.length == 0) {
        return nil;
    }
    if ([self hasNonFileUriScheme:trimmed]) {
        return nil;
    }
    if (trimmed.length >= 7 &&
        [[trimmed substringToIndex:7].lowercaseString isEqualToString:@"file://"]) {
        NSString *rest = [trimmed substringFromIndex:7];
        if (rest.length >= 10 &&
            [[rest substringToIndex:10].lowercaseString isEqualToString:@"localhost/"]) {
            rest = [rest substringFromIndex:9];
        }
        NSString *decoded = rest.stringByRemovingPercentEncoding ?: rest;
        if (decoded.length == 0 || ![decoded hasPrefix:@"/"]) {
            return nil;
        }
        return [NSURL fileURLWithPath:decoded];
    }
    return [NSURL fileURLWithPath:trimmed];
}

+ (CGSize)effectivePageSize:(PDFPage *)page {
    CGRect box = [page boundsForBox:kPDFDisplayBoxCropBox];
    if (CGRectIsEmpty(box)) {
        box = [page boundsForBox:kPDFDisplayBoxMediaBox];
    }
    BOOL rotated = (page.rotation % 180) != 0;
    CGFloat w = rotated ? CGRectGetHeight(box) : CGRectGetWidth(box);
    CGFloat h = rotated ? CGRectGetWidth(box) : CGRectGetHeight(box);
    return CGSizeMake(MAX(1.0, w), MAX(1.0, h));
}

- (void)applyDisplayConfiguration {
    _pdfView.displayDirection = kPDFDisplayDirectionVertical;
    _pdfView.displayMode = _singlePage ? kPDFDisplaySinglePage : kPDFDisplaySinglePageContinuous;
    _pdfView.displaysPageBreaks = YES;
    _pdfView.autoScales = NO;
    if (_singlePage || _pageSpacing <= 0.01) {
        _pdfView.pageBreakMargins = UIEdgeInsetsZero;
    } else {
        _pdfView.pageBreakMargins = UIEdgeInsetsMake(0, 0, _pageSpacing, 0);
    }
}

- (nullable UIScrollView *)internalScrollView {
    return [RNPdfViewerComponentView findScrollViewInView:_pdfView];
}

+ (nullable UIScrollView *)findScrollViewInView:(UIView *)view {
    for (UIView *subview in view.subviews) {
        if ([subview isKindOfClass:[UIScrollView class]]) {
            return (UIScrollView *)subview;
        }
        UIScrollView *nested = [self findScrollViewInView:subview];
        if (nested) {
            return nested;
        }
    }
    return nil;
}

- (void)configureInternalScrollView {
    UIScrollView *scrollView = [self internalScrollView];
    if (!scrollView) return;
    scrollView.showsVerticalScrollIndicator = _showsVerticalScrollIndicator;
    scrollView.showsHorizontalScrollIndicator = NO;
    scrollView.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
}

#pragma mark - Layout & Reading-Position Preservation

- (BOOL)captureAnchorPage:(PDFPage * _Nullable * _Nonnull)outPage
                pagePoint:(CGPoint *)outPoint
                    atTop:(BOOL *)outAtTop
           fromSinglePage:(BOOL *)outFromSinglePage {
    PDFDocument *doc = _pdfView.document;
    if (!doc || doc.pageCount == 0) {
        return NO;
    }
    if (_singlePage) {
        PDFPage *page = _pdfView.currentPage ?: [doc pageAtIndex:0];
        if (!page) return NO;
        *outPage = page;
        *outPoint = CGPointZero;
        *outAtTop = NO;
        *outFromSinglePage = YES;
        return YES;
    }
    UIScrollView *scrollView = [self internalScrollView];
    if (scrollView && scrollView.contentOffset.y <= -scrollView.contentInset.top + 2.0) {
        *outPage = [doc pageAtIndex:0];
        *outPoint = CGPointZero;
        *outAtTop = YES;
        *outFromSinglePage = NO;
        return (*outPage != nil);
    }
    CGPoint probe = CGPointMake(CGRectGetMidX(_pdfView.bounds), CGRectGetHeight(_pdfView.bounds) * 0.35);
    PDFPage *page = [_pdfView pageForPoint:probe nearest:YES] ?: _pdfView.currentPage;
    if (!page) return NO;
    *outPage = page;
    *outPoint = [_pdfView convertPoint:probe toPage:page];
    *outAtTop = NO;
    *outFromSinglePage = NO;
    return YES;
}

- (void)layoutSubviews {
    [super layoutSubviews];

    CGSize newSize = self.bounds.size;
    if (newSize.width <= 0 || newSize.height <= 0) {
        return;
    }

    PDFDocument *doc = _pdfView.document;
    BOOL sizeChanged = !CGSizeEqualToSize(_pdfView.frame.size, newSize);

    // Capture reading anchor BEFORE resizing PDFView when rotating or applying a layout-changing prop
    PDFPage *anchorPage = nil;
    CGPoint anchorPagePoint = CGPointZero;
    BOOL anchorAtTop = NO;
    BOOL anchorFromSinglePage = NO;
    BOOL shouldRestoreAnchor = NO;

    if (_hasPendingRestore) {
        anchorPage = _pendingRestorePage;
        anchorPagePoint = _pendingRestorePoint;
        anchorAtTop = _pendingRestoreAtTop;
        anchorFromSinglePage = _pendingRestoreFromSinglePage;
        shouldRestoreAnchor = (anchorPage != nil);
        _hasPendingRestore = NO;
        _pendingRestorePage = nil;
    } else if (doc && _hasFittedCurrentDocument && sizeChanged && _fittedBoundsSize.width > 0 && _fittedBoundsSize.height > 0) {
        shouldRestoreAnchor = [self captureAnchorPage:&anchorPage
                                            pagePoint:&anchorPagePoint
                                                atTop:&anchorAtTop
                                       fromSinglePage:&anchorFromSinglePage];
    }

    if (!CGRectEqualToRect(_pdfView.frame, self.bounds)) {
        _pdfView.frame = self.bounds;
    }
    [self configureInternalScrollView];

    if (!doc) {
        return;
    }

    BOOL needsRefit = !_hasFittedCurrentDocument ||
        std::fabs(newSize.width - _fittedBoundsSize.width) > 0.5 ||
        (_singlePage && std::fabs(newSize.height - _fittedBoundsSize.height) > 0.5);

    if (!needsRefit) {
        return;
    }

    BOOL firstFit = !_hasFittedCurrentDocument;
    NSInteger initialTargetPage = 0;
    if (firstFit) {
        NSInteger rawTarget = _pendingScrollPage >= 0 ? _pendingScrollPage : _initialPage;
        _pendingScrollPage = -1;
        initialTargetPage = MAX(0, MIN(rawTarget, (NSInteger)doc.pageCount - 1));
    }

    _suppressEvents = YES;

    // In single-page mode, select the target page BEFORE computing fitScale so fitScale uses its dimensions
    if (_singlePage) {
        PDFPage *targetSinglePage = firstFit
            ? [doc pageAtIndex:(NSUInteger)initialTargetPage]
            : (shouldRestoreAnchor ? anchorPage : _pdfView.currentPage);
        if (targetSinglePage && _pdfView.currentPage != targetSinglePage) {
            [_pdfView goToPage:targetSinglePage];
        }
    }

    CGFloat fit = [self computeFitScaleForSize:newSize];
    if (!std::isfinite(fit) || fit <= 0) {
        _suppressEvents = NO;
        return;
    }

    _fitScale = fit;
    _fittedBoundsSize = newSize;
    [self applyZoomLimitsForCurrentFitScale];
    _pdfView.scaleFactor = _fitScale * _minZoom;
    [_pdfView layoutIfNeeded];

    _hasFittedCurrentDocument = YES;

    if (firstFit) {
        if (!_singlePage) {
            if (initialTargetPage > 0) {
                [self navigateToPage:initialTargetPage animated:NO];
            } else {
                [self scrollToDocumentTop];
            }
            // PDFView completes its internal PDFDocumentView layout on the next runloop turn
            // after initial document/scaleFactor assignment, which can shift scroll position.
            // Re-assert initial page only if no newer navigation/interaction occurred.
            NSInteger gen = _loadGeneration;
            NSInteger navGen = _navigationGeneration;
            __weak RNPdfViewerComponentView *weakSelf = self;
            dispatch_async(dispatch_get_main_queue(), ^{
                __strong RNPdfViewerComponentView *strongSelf = weakSelf;
                if (!strongSelf ||
                    strongSelf->_loadGeneration != gen ||
                    strongSelf->_navigationGeneration != navGen ||
                    strongSelf->_singlePage ||
                    strongSelf->_pdfView.document == nil) {
                    return;
                }
                UIScrollView *sv = [strongSelf internalScrollView];
                if (sv && (sv.isTracking || sv.isDragging || sv.isDecelerating || sv.isZooming)) {
                    [strongSelf emitPageIfChanged];
                    return;
                }
                if (initialTargetPage > 0) {
                    [strongSelf navigateToPage:initialTargetPage animated:NO];
                } else {
                    [strongSelf scrollToDocumentTop];
                }
                [strongSelf emitScaleIfChanged];
                [strongSelf emitPageIfChanged];
            });
        }
    } else if (shouldRestoreAnchor && anchorPage && !_singlePage) {
        if (anchorAtTop) {
            [self scrollToDocumentTop];
        } else if (anchorFromSinglePage) {
            NSUInteger idx = [doc indexForPage:anchorPage];
            if (idx != NSNotFound) {
                [self navigateToPage:(NSInteger)idx animated:NO];
            }
        } else {
            [self restoreAnchorPage:anchorPage pagePoint:anchorPagePoint viewportRatio:0.35];
        }
    }

    _suppressEvents = NO;
    [self emitScaleIfChanged];
    // When firstFit in continuous mode targets initialPage > 0, PDFKit's internal layout may still
    // report page 0 until the deferred next-runloop settle completes; avoid emitting a spurious 0 -> N jump.
    BOOL deferInitialPageEmit = firstFit &&
        !_singlePage &&
        initialTargetPage > 0 &&
        _pdfView.currentPage != [doc pageAtIndex:(NSUInteger)initialTargetPage];
    if (!deferInitialPageEmit) {
        [self emitPageIfChanged];
    }
}

- (CGFloat)computeFitScaleForSize:(CGSize)size {
    PDFDocument *doc = _pdfView.document;
    if (!doc || doc.pageCount == 0) {
        return 1.0;
    }
    if (_singlePage) {
        PDFPage *page = _pdfView.currentPage ?: [doc pageAtIndex:0];
        if (!page) return 1.0;
        CGSize pageSize = [RNPdfViewerComponentView effectivePageSize:page];
        return MIN(size.width / pageSize.width, size.height / pageSize.height);
    }
    CGFloat refWidth = _maxPageWidthPt;
    if (refWidth <= 0) {
        PDFPage *page = _pdfView.currentPage ?: [doc pageAtIndex:0];
        refWidth = page ? [RNPdfViewerComponentView effectivePageSize:page].width : size.width;
    }
    return refWidth > 0 ? (size.width / refWidth) : 1.0;
}

- (void)applyZoomLimitsForCurrentFitScale {
    if (_fitScale <= 0) return;
    _pdfView.minScaleFactor = _fitScale * _minZoom;
    _pdfView.maxScaleFactor = _fitScale * _maxZoom;
    BOOL clamped = NO;
    if (_pdfView.scaleFactor < _pdfView.minScaleFactor) {
        _pdfView.scaleFactor = _pdfView.minScaleFactor;
        clamped = YES;
    } else if (_pdfView.scaleFactor > _pdfView.maxScaleFactor) {
        _pdfView.scaleFactor = _pdfView.maxScaleFactor;
        clamped = YES;
    }
    if (clamped) {
        [self emitScaleIfChanged];
    }
}

- (void)scrollToDocumentTop {
    UIScrollView *scrollView = [self internalScrollView];
    if (scrollView) {
        CGFloat topY = -scrollView.contentInset.top;
        [scrollView setContentOffset:CGPointMake(scrollView.contentOffset.x, topY) animated:NO];
        return;
    }
    PDFDocument *doc = _pdfView.document;
    if (doc.pageCount > 0) {
        PDFPage *firstPage = [doc pageAtIndex:0];
        if (firstPage) {
            [_pdfView goToPage:firstPage];
        }
    }
}

- (void)restoreAnchorPage:(PDFPage *)anchorPage pagePoint:(CGPoint)pagePoint viewportRatio:(CGFloat)ratio {
    UIScrollView *scrollView = [self internalScrollView];
    if (!scrollView) {
        PDFDestination *dest = [[PDFDestination alloc] initWithPage:anchorPage atPoint:pagePoint];
        [_pdfView goToDestination:dest];
        return;
    }
    CGPoint converted = [_pdfView convertPoint:pagePoint fromPage:anchorPage];
    CGFloat desiredViewY = CGRectGetHeight(_pdfView.bounds) * ratio;
    CGFloat deltaY = converted.y - desiredViewY;
    CGFloat minY = -scrollView.contentInset.top;
    CGFloat maxY = MAX(minY, scrollView.contentSize.height - CGRectGetHeight(scrollView.bounds) + scrollView.contentInset.bottom);
    CGFloat nextY = MAX(minY, MIN(maxY, scrollView.contentOffset.y + deltaY));
    [scrollView setContentOffset:CGPointMake(scrollView.contentOffset.x, nextY) animated:NO];
}

- (void)navigateToPage:(NSInteger)pageIndex animated:(BOOL)animated {
    PDFDocument *doc = _pdfView.document;
    if (!doc || doc.pageCount == 0) return;
    NSUInteger clamped = (NSUInteger)MAX(0, MIN(pageIndex, (NSInteger)doc.pageCount - 1));
    PDFPage *page = [doc pageAtIndex:clamped];
    if (!page) return;

    if (_singlePage) {
        if (_pdfView.currentPage == page) {
            [self emitPageIfChanged];
            return;
        }
        [_pdfView goToPage:page];
        _fittedBoundsSize = CGSizeZero;
        [self setNeedsLayout];
        [self emitPageIfChanged];
        return;
    }

    UIScrollView *scrollView = [self internalScrollView];
    if (scrollView) {
        CGRect pageBox = [page boundsForBox:_pdfView.displayBox];
        CGRect rectInView = [_pdfView convertRect:pageBox fromPage:page];
        CGFloat minY = -scrollView.contentInset.top;
        CGFloat maxY = MAX(minY, scrollView.contentSize.height - CGRectGetHeight(scrollView.bounds) + scrollView.contentInset.bottom);
        CGFloat targetY = MAX(minY, MIN(maxY, scrollView.contentOffset.y + rectInView.origin.y));
        [scrollView setContentOffset:CGPointMake(scrollView.contentOffset.x, targetY) animated:animated];
    } else {
        [_pdfView goToPage:page];
    }
    [self emitPageIfChanged];
}

#pragma mark - Double Tap Zoom

- (void)handleDoubleTap:(UITapGestureRecognizer *)recognizer {
    if (recognizer.state != UIGestureRecognizerStateEnded ||
        _pdfView.document == nil ||
        !_hasFittedCurrentDocument ||
        _fitScale <= 0) {
        return;
    }
    CGFloat currentNormalized = _pdfView.scaleFactor / _fitScale;
    CGFloat targetNormalized = (currentNormalized > _minZoom + 0.08)
        ? _minZoom
        : MIN(_maxZoom, MAX(_minZoom, kDoubleTapTargetZoom));
    if (std::fabs(targetNormalized - currentNormalized) < 0.01) {
        return;
    }

    _navigationGeneration += 1;
    NSInteger gen = _loadGeneration;
    CGFloat targetScaleFactor = _fitScale * targetNormalized;

    CGPoint tapPoint = [recognizer locationInView:_pdfView];
    PDFPage *tappedPage = [_pdfView pageForPoint:tapPoint nearest:YES];
    CGPoint pagePoint = tappedPage ? [_pdfView convertPoint:tapPoint toPage:tappedPage] : CGPointZero;
    UIScrollView *scrollView = [self internalScrollView];

    __weak RNPdfViewerComponentView *weakSelf = self;
    [UIView animateWithDuration:0.24
                          delay:0
                        options:UIViewAnimationOptionCurveEaseOut | UIViewAnimationOptionBeginFromCurrentState
                     animations:^{
                         __strong RNPdfViewerComponentView *strongSelf = weakSelf;
                         if (!strongSelf || strongSelf->_loadGeneration != gen || strongSelf->_pdfView.document == nil) {
                             return;
                         }
                         strongSelf->_pdfView.scaleFactor = targetScaleFactor;
                         [strongSelf->_pdfView layoutIfNeeded];
                         if (scrollView && tappedPage) {
                             CGPoint newPt = [strongSelf->_pdfView convertPoint:pagePoint fromPage:tappedPage];
                             CGFloat dx = newPt.x - tapPoint.x;
                             CGFloat dy = newPt.y - tapPoint.y;
                             CGFloat minX = -scrollView.contentInset.left;
                             CGFloat maxX = MAX(minX, scrollView.contentSize.width - CGRectGetWidth(scrollView.bounds) + scrollView.contentInset.right);
                             CGFloat minY = -scrollView.contentInset.top;
                             CGFloat maxY = MAX(minY, scrollView.contentSize.height - CGRectGetHeight(scrollView.bounds) + scrollView.contentInset.bottom);
                             CGFloat nextX = MAX(minX, MIN(maxX, scrollView.contentOffset.x + dx));
                             CGFloat nextY = MAX(minY, MIN(maxY, scrollView.contentOffset.y + dy));
                             scrollView.contentOffset = CGPointMake(nextX, nextY);
                         }
                     }
                     completion:^(BOOL finished) {
                         __strong RNPdfViewerComponentView *strongSelf = weakSelf;
                         if (!strongSelf || strongSelf->_loadGeneration != gen) {
                             return;
                         }
                         [strongSelf emitScaleIfChanged];
                         [strongSelf emitPageIfChanged];
                     }];
}

- (BOOL)gestureRecognizer:(UIGestureRecognizer *)gestureRecognizer
    shouldRecognizeSimultaneouslyWithGestureRecognizer:(UIGestureRecognizer *)otherGestureRecognizer {
    if ([otherGestureRecognizer isKindOfClass:[UITapGestureRecognizer class]]) {
        UITapGestureRecognizer *otherTap = (UITapGestureRecognizer *)otherGestureRecognizer;
        if (otherTap.numberOfTapsRequired == 2) {
            return NO;
        }
    }
    return YES;
}

- (BOOL)gestureRecognizer:(UIGestureRecognizer *)gestureRecognizer
    shouldBeRequiredToFailByGestureRecognizer:(UIGestureRecognizer *)otherGestureRecognizer {
    if (gestureRecognizer == _doubleTapRecognizer &&
        [otherGestureRecognizer isKindOfClass:[UITapGestureRecognizer class]]) {
        UITapGestureRecognizer *otherTap = (UITapGestureRecognizer *)otherGestureRecognizer;
        return otherTap.numberOfTapsRequired == 2;
    }
    return NO;
}

#pragma mark - Notifications & Event Emission

- (void)handlePageChangedNotification:(NSNotification *)notification {
    if (notification.object != _pdfView) return;
    [self emitPageIfChanged];
}

- (void)handleScaleChangedNotification:(NSNotification *)notification {
    if (notification.object != _pdfView) return;
    [self emitScaleIfChanged];
}

- (void)emitPageIfChanged {
    if (!_hasFittedCurrentDocument || _suppressEvents) return;
    PDFDocument *doc = _pdfView.document;
    PDFPage *page = _pdfView.currentPage;
    if (!doc || !page || doc.pageCount == 0) return;

    NSUInteger index = [doc indexForPage:page];
    if (index == NSNotFound) return;

    NSInteger pageInt = (NSInteger)index;
    if (pageInt != _lastReportedPage) {
        _lastReportedPage = pageInt;
        if (_eventEmitter) {
            PdfViewerEventEmitter::OnPageChange payload{};
            payload.page = (int)pageInt;
            payload.pageCount = (int)doc.pageCount;
            self.eventEmitter.onPageChange(payload);
        }
    }
}

- (void)emitScaleIfChanged {
    if (!_hasFittedCurrentDocument || _suppressEvents || _pdfView.document == nil || _fitScale <= 0) return;
    CGFloat normalized = _pdfView.scaleFactor / _fitScale;
    CGFloat rounded = std::round(normalized * 100.0) / 100.0;
    if (std::fabs(rounded - _lastReportedScale) >= 0.005) {
        _lastReportedScale = rounded;
        if (_eventEmitter) {
            PdfViewerEventEmitter::OnScaleChange payload{};
            payload.scale = (float)rounded;
            self.eventEmitter.onScaleChange(payload);
        }
    }
}

- (void)emitErrorOnMainForGeneration:(NSInteger)gen code:(NSString *)code message:(NSString *)message {
    __weak RNPdfViewerComponentView *weakSelf = self;
    dispatch_async(dispatch_get_main_queue(), ^{
        __strong RNPdfViewerComponentView *strongSelf = weakSelf;
        if (!strongSelf || strongSelf->_loadGeneration != gen) return;
        if (strongSelf->_eventEmitter) {
            PdfViewerEventEmitter::OnError payload{};
            payload.code = RCTStringFromNSString(code);
            payload.message = RCTStringFromNSString(message);
            strongSelf.eventEmitter.onError(payload);
        }
    });
}

@end
