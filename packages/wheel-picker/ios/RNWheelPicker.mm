#import "RNWheelPicker.h"

@interface RNWheelPicker() <UIPickerViewDataSource, UIPickerViewDelegate>
@end

@implementation RNWheelPicker {
    BOOL _isUpdating;
    BOOL _needsReload;
    BOOL _needsSelect;
    NSUInteger _selectionToken;
}

- (instancetype)initWithFrame:(CGRect)frame {
    if ((self = [super initWithFrame:frame])) {
        _font = [UIFont systemFontOfSize:14];
        _textAlign = NSTextAlignmentCenter;
        _itemHeight = 36;
        _textColorOut = [UIColor blackColor];
        _textColorCenter = [UIColor blackColor];
        _cyclic = NO;
        self.delegate = self;
        self.dataSource = self;
    }
    return self;
}

- (void)layoutSubviews {
    [super layoutSubviews];
    NSArray<UIView *> *subviews = self.subviews;
    for (NSUInteger i = 0; i < subviews.count; i++) {
        if (i != 0) {
            UIView *curtain = [subviews objectAtIndex:i];
            curtain.hidden = YES;
        }
    }
}

- (void)beginUpdates {
    _isUpdating = YES;
}

- (void)endUpdates {
    _isUpdating = NO;
    BOOL shouldReload = _needsReload;
    BOOL shouldSelect = _needsSelect;
    _needsReload = NO;
    _needsSelect = NO;

    if (shouldReload) {
        [self reloadAllComponents];
        [self setNeedsLayout];
    }
    if (shouldReload || shouldSelect) {
        [self selectSelectedIndexAnimated:NO];
    }
}

- (void)scheduleReloadAndSelect {
    if (_isUpdating) {
        _needsReload = YES;
        _needsSelect = YES;
    } else {
        [self reloadAllComponents];
        [self selectSelectedIndexAnimated:NO];
        [self setNeedsLayout];
    }
}

- (void)scheduleSelect {
    if (_isUpdating) {
        _needsSelect = YES;
    } else {
        [self selectSelectedIndexAnimated:NO];
    }
}

- (void)setItems:(NSArray<NSString *> *)items {
    NSArray<NSString *> *nextItems = items ? [items copy] : @[];
    if ([_items isEqualToArray:nextItems]) {
        return;
    }
    _items = nextItems;
    [self scheduleReloadAndSelect];
}

- (void)setItemHeight:(CGFloat)itemHeight {
    CGFloat clamped = MAX(1.0, itemHeight);
    if (fabs(_itemHeight - clamped) < 0.01) {
        return;
    }
    _itemHeight = clamped;
    [self scheduleReloadAndSelect];
}

- (void)setFont:(UIFont *)font {
    UIFont *nextFont = font ?: [UIFont systemFontOfSize:14];
    if ([_font isEqual:nextFont]) {
        return;
    }
    _font = nextFont;
    [self scheduleReloadAndSelect];
}

- (void)setTextColorCenter:(UIColor *)textColorCenter {
    UIColor *nextColor = textColorCenter ?: [UIColor blackColor];
    if ([_textColorCenter isEqual:nextColor]) {
        return;
    }
    _textColorCenter = nextColor;
    [self scheduleReloadAndSelect];
}

- (void)setTextColorOut:(UIColor *)textColorOut {
    UIColor *nextColor = textColorOut ?: [UIColor blackColor];
    if ([_textColorOut isEqual:nextColor]) {
        return;
    }
    _textColorOut = nextColor;
    [self scheduleReloadAndSelect];
}

- (void)setSelectedIndex:(NSInteger)selectedIndex {
    NSInteger normalized = MAX(0, selectedIndex);
    if (_selectedIndex != normalized) {
        _selectedIndex = normalized;
        [self scheduleSelect];
    }
}

- (void)setCyclic:(BOOL)cyclic {
    if (_cyclic != cyclic) {
        _cyclic = cyclic;
        [self scheduleReloadAndSelect];
    }
}

- (BOOL)isCyclicEnabled {
    return _cyclic && _items.count > 1;
}

- (NSInteger)numberOfRows {
    if ([self isCyclicEnabled]) {
        return _items.count * 1000;
    }
    return _items.count;
}

- (NSInteger)logicalIndexForRow:(NSInteger)row {
    if (_items.count == 0) {
        return 0;
    }

    NSInteger index = row % (NSInteger)_items.count;
    return index < 0 ? index + (NSInteger)_items.count : index;
}

- (NSInteger)rowForSelectedIndex:(NSInteger)selectedIndex {
    if (_items.count == 0) {
        return 0;
    }

    NSInteger index = MIN(MAX(selectedIndex, 0), (NSInteger)_items.count - 1);
    if (![self isCyclicEnabled]) {
        return index;
    }

    NSInteger middleRow = [self numberOfRows] / 2;
    NSInteger middleGroupStart = middleRow - [self logicalIndexForRow:middleRow];
    return middleGroupStart + index;
}

- (void)selectSelectedIndexAnimated:(BOOL)animated {
    if (_items.count == 0) {
        return;
    }

    NSUInteger token = ++_selectionToken;
    RNWheelPicker * __weak weakSelf = self;
    dispatch_async(dispatch_get_main_queue(), ^{
        RNWheelPicker *strongSelf = weakSelf;
        if (!strongSelf || strongSelf->_selectionToken != token || strongSelf->_items.count == 0) {
            return;
        }
        NSInteger row = [strongSelf rowForSelectedIndex:strongSelf->_selectedIndex];
        [strongSelf selectRow:row inComponent:0 animated:animated];
    });
}

#pragma mark - UIPickerViewDataSource protocol

- (NSInteger)numberOfComponentsInPickerView:(__unused UIPickerView *)pickerView {
    return 1;
}

- (NSInteger)pickerView:(__unused UIPickerView *)pickerView
numberOfRowsInComponent:(__unused NSInteger)component {
    return [self numberOfRows];
}

#pragma mark - UIPickerViewDelegate methods

- (NSString *)pickerView:(__unused UIPickerView *)pickerView
             titleForRow:(NSInteger)row
            forComponent:(__unused NSInteger)component {
    if (_items.count == 0) {
        return @"";
    }
    return _items[[self logicalIndexForRow:row]];
}

- (CGFloat)pickerView:(__unused UIPickerView *)pickerView rowHeightForComponent:(__unused NSInteger)component {
    return _itemHeight;
}

- (UIView *)pickerView:(UIPickerView *)pickerView
            viewForRow:(NSInteger)row
          forComponent:(NSInteger)component
           reusingView:(UILabel *)label {
    if (!label) {
        label = [[UILabel alloc] initWithFrame:(CGRect){
            CGPointZero,
            {
                [pickerView rowSizeForComponent:component].width,
                [pickerView rowSizeForComponent:component].height,
            }
        }];
    }

    label.font = _font;
    label.textColor = _textColorOut;
    label.textAlignment = _textAlign;
    label.text = [self pickerView:pickerView titleForRow:row forComponent:component];

    RNWheelPicker * __weak weakSelf = self;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
        RNWheelPicker *strongSelf = weakSelf;
        if (!strongSelf) {
            return;
        }
        UILabel *selectedLabel = (UILabel *)[pickerView viewForRow:row forComponent:component];
        selectedLabel.textColor = strongSelf->_textColorCenter;
    });

    return label;
}

- (void)pickerView:(__unused UIPickerView *)pickerView
      didSelectRow:(NSInteger)row inComponent:(__unused NSInteger)component {
    if (_items.count == 0) {
        return;
    }
    NSInteger selectedIndex = [self logicalIndexForRow:row];
    _selectedIndex = selectedIndex;

    if ([self isCyclicEnabled]) {
        NSInteger totalRows = [self numberOfRows];
        NSInteger safeMargin = (NSInteger)_items.count * 10;
        if (row < safeMargin || row > totalRows - safeMargin) {
            NSInteger centeredRow = [self rowForSelectedIndex:selectedIndex];
            [self selectRow:centeredRow inComponent:0 animated:NO];
        }
    }

    if (_onItemSelected && _items.count > (NSUInteger)selectedIndex) {
        _onItemSelected(selectedIndex);
    }
}

@end
