// public/js/app.js
const IS_DEV = window.location.hostname.includes('localhost') || 
               window.location.hostname.includes('127.0.0.1');

if (IS_DEV) {
    console.log('🔄 app.js loading...');
}

// Initialize Heroku Backend URL at module level
const HEROKU_BACKEND_URL = window.HEROKU_BACKEND_URL || 'http://localhost:3000';

// Sliding aluminium doors: a door with a fixed partition must keep at least this
// much openable height. The default fixed partition is 500mm, so the default
// openable height is (fullHeight - 500).
const ALU_DOOR_MIN_OPENABLE_HEIGHT = 1800;
const ALU_DOOR_DEFAULT_FIXED_HEIGHT = 500;

// Steel doors follow the SAME 1800mm openable-height rule as aluminium doors.
// Kept as separate constants (not reused) so the steel naming stays distinct and
// the two rules can be tuned independently. Must match
// STEEL_DOOR_MIN_OPENABLE_HEIGHT / STEEL_DOOR_DEFAULT_FIXED_HEIGHT in
// cb-app.backend/services/steelCalculationServiceBridge.js.
const STEEL_SLIDING_DOOR_MIN_OPENABLE_HEIGHT = 1800;
const STEEL_SLIDING_DOOR_DEFAULT_FIXED_HEIGHT = 500;

document.addEventListener('DOMContentLoaded', function() {
    if (IS_DEV) {
        console.log('DOM fully loaded');
        console.log('🔍 Checking for calculate button...');
    }
    const currentPage = getCurrentPageType();
    if (IS_DEV) {
        console.log(`📄 Current page type: ${currentPage} (from ${window.location.pathname})`);
    }

    // Initialize variables
    let cost = 0;

    // Test backend connection immediately
    testBackendConnection();
    
    // Add event listener to calculate button
    const calculateButton = document.querySelector('.startButton');
    if (calculateButton) {
        calculateButton.addEventListener('click', () => calculateCost(currentPage));
        console.log('Calculate button event listener added');
    } else {
        console.error('Calculate button not found');
    }
    
    // Add event listener to add to cart button
    const addToCartButton = document.getElementById('add-to-cart');
    if (addToCartButton) {
        addToCartButton.addEventListener('click', addToCart);
    }

    // Steel pages: "Exclude glazing?" re-prices the quote already on screen, so the
    // cost box updates without pressing Calculate again. Toggling before the first
    // calculation does nothing (there is no quote to revise yet).
    const glazingToggle = document.getElementById('glazing-toggle');
    if (glazingToggle) {
        glazingToggle.addEventListener('change', () => {
            const costBox = document.getElementById('cost');
            if (costBox && costBox.value) {
                calculateCost(currentPage);
            }
        });
    }
    
    // Add event listeners for preview updates (with null checks)
    const noOfPanelsEl = document.getElementById('noOfPanels');
    const fixedPartitionEl = document.getElementById('fixedPartition');
    const topHungWindowTypeEl = document.getElementById('topHungWindowType');
    const casementTypeSelector = document.getElementById('casementTypeSelector');
    const profileColourEl = document.getElementById('profileColour');
    
    if (noOfPanelsEl) noOfPanelsEl.addEventListener('change', updatePreview);
    if (fixedPartitionEl) fixedPartitionEl.addEventListener('change', updatePreview);
    if (profileColourEl) profileColourEl.addEventListener('change', updateProfileConfig);

    // Handle casement type selection 
    document.addEventListener('casementChanged', function(e) {
        console.log('CasementChanged event received:', e.detail);
        updatePreview();
        updateCalculationObject();
    });

    // Handle top-hung type selection 
    document.addEventListener('topHungChanged', function(e) {
        console.log('TopHungChanged event received:', e.detail);
        
        // Get current dimensions
        const totalHeight = parseInt(document.getElementById('heightId')?.value || 0);
        const totalWidth = parseInt(document.getElementById('widthId')?.value || 0);
        
        // Update vent fields based on selected type
        if (typeof validateTopHungDimensions === 'function') {
            validateTopHungDimensions(
                e.detail.type,
                null, null,
                totalWidth || 0,
                totalHeight || 0
            );
        }
        
        updatePreview();
        if (typeof updateTopHungVentFields === 'function') {
            updateTopHungVentFields(e.detail.type);
        }
    });

    // Handle sliding type selection
    document.addEventListener('slidingChanged', function(e) {
        console.log('SlidingChanged event received:', e.detail);
        updatePreview();
        // Update hidden fields or state
        if (window.selectedSlidingTypeKey) {
            // Store the selected type key for calculation
            window.currentSlidingTypeKey = e.detail.typeKey;
        }
        // Trigger any dependent updates
        updateSlidingConfiguration(e.detail);
    });

    // Function to update sliding configuration when type changes
    function updateSlidingConfiguration(detail) {
        // Update any UI elements that depend on the sliding type
        const fixedHeightContainer = document.getElementById('fixedHeightContainer');
        if (fixedHeightContainer) {
            if (detail.hasFixedHeight) {
                fixedHeightContainer.classList.add('visible');
            } else {
                fixedHeightContainer.classList.remove('visible');
            }
        }
    }

    // Handle sliding aluminium doors type selection
    document.addEventListener('slidingAluDoorChanged', function(e) {
        console.log('SlidingAluDoorChanged event received:', e.detail);
        updatePreview();
        // Update hidden fields or state
        if (window.selectedSlidingAluDoorTypeKey) {
            // Store the selected type key for calculation
            window.currentSlidingAluDoorTypeKey = e.detail.typeKey;
        }
        // Trigger any dependent updates
        updateSlidingAluDoorConfiguration(e.detail);
    });

    // Function to update sliding aludoor configuration when type changes
    function updateSlidingAluDoorConfiguration(detail) {
        // Update any UI elements that depend on the sliding type
        const fixedHeightContainer = document.getElementById('fixedHeightContainer');
        if (fixedHeightContainer) {
            if (detail.hasFixedHeight) {
                fixedHeightContainer.classList.add('visible');
            } else {
                fixedHeightContainer.classList.remove('visible');
            }
        }
    }

    // Initialize preview based on page type
    updatePreview();

    // ============================================
    // SLIDING WINDOW CALCULATION (UPDATED)
    // ============================================
    async function calculateSlidingCost() {
        // Get values for sliding windows
        const height = parseInt(document.getElementById('heightId')?.value || 0);
        const width = parseInt(document.getElementById('widthId')?.value || 0);
        const profileColour = document.getElementById('profileColour')?.value || 'white';
        const glassType = document.getElementById('glassType')?.value || 'clear';
        const glassThickness = document.getElementById('glassThickness')?.value || '4mm';
        
        let selectedTypeKey = window.selectedSlidingTypeKey || null;
        
        // Log the current selection for debugging
        console.log(`🔑 Selected type key from window: ${selectedTypeKey}`);
        
        // If no type selected yet, default to type1
        if (!selectedTypeKey) {
            console.log('⚠️ No sliding type selected, defaulting to type1');
            selectedTypeKey = 'type1';
        }
        
        // Get fixed height if applicable
        let fixedHeight = null;
        const fixedHeightInput = document.getElementById('fixedHeightInput');
        if (fixedHeightInput && fixedHeightInput.value.trim() !== '') {
            fixedHeight = parseInt(fixedHeightInput.value);
        }
        
        // If no fixed height but type supports it, use default 500
        if (fixedHeight === null || isNaN(fixedHeight)) {
            const selectedType = window.getSelectedSlidingType ? window.getSelectedSlidingType() : null;
            if (selectedType && selectedType.hasFixedHeight) {
                fixedHeight = 500; // Default
            }
        }
        
        // Validate inputs
        if (!height || !width || height <= 0 || width <= 0) {
            alert('Please enter valid height and width values');
            return null;
        }
        
// Validate fixed height if provided
if (fixedHeight !== null && !isNaN(fixedHeight)) {
    // Check if this is a double fixed type
    const isDoubleFixed = selectedTypeKey === 'type3' || 
                         selectedTypeKey === 'type6' || 
                         selectedTypeKey === 'type9' || 
                         selectedTypeKey === 'type10' || 
                         selectedTypeKey === 'type11' || 
                         selectedTypeKey === 'type12';
    
    // Calculate total fixed height
    const totalFixedHeight = isDoubleFixed ? fixedHeight * 2 : fixedHeight;
    const openableHeight = height - totalFixedHeight;
    
    // Different minimums for single vs double fixed
    const minOpenableHeight = isDoubleFixed ? height * 0.5 : height * 0.6;
    
    if (openableHeight < minOpenableHeight) {
        if (isDoubleFixed) {
            alert(`Fixed height of ${fixedHeight}mm each (${totalFixedHeight}mm total) is too large. The sliding section would be only ${openableHeight}mm (${(openableHeight/height*100).toFixed(0)}% of total). Please select a different design or reduce the 'Fixed Height input'.`);
        } else {
            alert(`Fixed height of ${fixedHeight}mm is too large. The sliding section would be only ${openableHeight}mm (${(openableHeight/height*100).toFixed(0)}% of total). Please select a different design or reduce the 'Fixed Height input'.`);
        }
        return null;
    }
}
        
        console.log('Calculating sliding window cost:', {
            height, width, profileColour, selectedTypeKey, fixedHeight, glassType, glassThickness
        });
        
        try {
            const requestData = {
                height,
                width,
                noOfPanels: '2', // Legacy field - will be overridden by typeKey
                fixedPartition: 'noPartition', // Legacy field - will be overridden by typeKey
                slidingTypeKey: selectedTypeKey, // Pass the selected type key directly
                fixedHeight: fixedHeight, // Pass the fixed height if applicable
                glassType,
                glassThickness,
                profileColour
            };
            
            const response = await fetch(`${HEROKU_BACKEND_URL}/api/calculations`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(requestData)
            });
            
            console.log('Response status:', response.status);
            
            if (!response.ok) {
                throw new Error(`Network response was not ok: ${response.status}`);
            }
            
            const data = await response.json();

            
            if (data.success && data.totalCost !== undefined) {
                return {
                    cost: data.totalCost,
                    breakdown: data.breakdown,
                    requestData
                };
            } else {
                throw new Error('Invalid response format from server');
            }
            
        } catch (error) {
            console.error('Error calculating sliding cost:', error);
            alert('Error calculating cost. Please try again.');
            if (error.message.includes('Failed to fetch')) {
                alert('Calculator engine is waking up. Please give it a few seconds.');
            }
            return null;
        }
    }

    // ============================================
    // STEEL SLIDING WINDOW CALCULATION (UPDATED)
    // ============================================
    const CHINA_CONFLICT_MESSAGE = 'This design & measurements have been flagged as conflicting with practical designs but allowed anyways.';

    // Small (i) beside the cost, shown only when a flagged design was allowed.
    function showChinaConflictNote() {
        const cost = document.getElementById('cost');
        if (!cost) return;

        let note = document.getElementById('china-conflict-note');
        if (!note) {
            note = document.createElement('span');
            note.id = 'china-conflict-note';
            note.textContent = ' \u24d8';
            note.title = CHINA_CONFLICT_MESSAGE;
            note.style.cssText = 'cursor:pointer;color:#c0392b;margin-left:6px;font-weight:bold;';
            note.addEventListener('click', function () { alert(CHINA_CONFLICT_MESSAGE); });
            cost.parentNode.insertBefore(note, cost.nextSibling);
        }
        note.style.display = 'inline';
    }

    function hideChinaConflictNote() {
        const note = document.getElementById('china-conflict-note');
        if (note) note.style.display = 'none';
    }

    async function calculateBathroomDoorsCost() {
        const height = parseInt(document.getElementById('heightId')?.value || 0);
        const width = parseInt(document.getElementById('widthId')?.value || 0);
        const glassType = document.getElementById('glassType')?.value || 'clear';
        const glassThickness = document.getElementById('glassThickness')?.value || '4mm';
        // Order spec (does not affect the price), but the cart record requires it.
        const profileColour = document.getElementById('profileColour')?.value || 'white';

        let selectedTypeKey = window.selectedChinaSeriesTypeKey || null;
        if (!selectedTypeKey) selectedTypeKey = 'chinaSeriesType61';

        const conflictEligible = selectedTypeKey === 'chinaSeriesType64' || selectedTypeKey === 'chinaSeriesType65';
        const allowConflict = conflictEligible
            && typeof window.isChinaConflictAllowed === 'function'
            && window.isChinaConflictAllowed(selectedTypeKey);

        const doorWidthInput = document.getElementById('doorWidthInput');
        const doorHeightInput = document.getElementById('doorHeightInput');

        const doorWidth = doorWidthInput && doorWidthInput.value.trim() !== ''
            ? parseInt(doorWidthInput.value)
            : null;
        const doorHeight = doorHeightInput && doorHeightInput.value.trim() !== ''
            ? parseInt(doorHeightInput.value)
            : null;

        if (!height || !width || height <= 0 || width <= 0) {
            alert('Please enter valid height and width values');
            return null;
        }

        const requestData = {
            height,
            width,
            chinaSeriesTypeKey: selectedTypeKey,
            doorWidth,
            doorHeight,
            glassType,
            glassThickness,
            profileColour,
            allowConflict
        };

        console.log('🛁 China series request:', requestData);

        const response = await fetch(`${HEROKU_BACKEND_URL}/api/china-calculations`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(requestData)
        });

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
            // A refusal, not a failure. When the backend says a better type fits,
            // select its tile so the user only has to press calculate again.
            if (data.fallbackType) {
                const applied = typeof window.selectChinaSeriesTypeByKey === 'function'
                    ? window.selectChinaSeriesTypeByKey(data.fallbackType)
                    : false;

                console.log(`↪️ Fallback to ${data.fallbackType}: ${applied ? 'selected' : 'NOT selected'}`);

                // Remember which type was refused so that re-selecting it opts in.
                window.lastDeniedChinaType = selectedTypeKey;

                const hint = conflictEligible
                    ? ' .. reselect again if you really want the earlier design.'
                    : '';
                alert((data.message || 'That type cannot be used for these dimensions.') + hint);
                return null;
            }

            alert(data.message || data.error || `Calculation failed (${response.status})`);
            return null;
        }

        // Non-fatal adjustment, e.g. a door width trimmed to the 1200mm maximum.
        if (data.notice) alert(data.notice);

        if (data.conflictAllowed) {
            showChinaConflictNote();
        } else {
            hideChinaConflictNote();
        }

        if (data.success && data.totalCost !== undefined) {
            return {
                cost: data.totalCost,
                breakdown: data.breakdown,
                requestData: {
                    ...requestData,
                    doorWidth: data.doorWidth,
                    doorHeight: data.doorHeight
                }
            };
        }

        throw new Error('Invalid response format from server');
    }

    async function calculateSteelSlidingWindowCost() {
        // Get values for sliding windows
        const height = parseInt(document.getElementById('heightId')?.value || 0);
        const width = parseInt(document.getElementById('widthId')?.value || 0);
        const profileColour = document.getElementById('profileColour')?.value || 'white';
        const profileGauge = document.getElementById('profileGauge')?.value || '14G_1.9';
        const glassType = document.getElementById('glassType')?.value || 'clear';
        const glassThickness = document.getElementById('glassThickness')?.value || '4mm';
        
        let selectedTypeKey = window.selectedSteelSlidingWindowTypeKey || null;
        
        // Log the current selection for debugging
        console.log(`🔑 Selected type key from window: ${selectedTypeKey}`);
        
        // If no type selected yet, default to steelType1
        if (!selectedTypeKey) {
            console.log('⚠️ No sliding type selected, defaulting to steelType1');
            selectedTypeKey = 'steelType1';
        }
        
        // Get fixed height if applicable
        let fixedHeight = null;
        const fixedHeightInput = document.getElementById('fixedHeightInput');
        if (fixedHeightInput && fixedHeightInput.value.trim() !== '') {
            fixedHeight = parseInt(fixedHeightInput.value);
        }
        
        // If no fixed height but type supports it, use default 500
        if (fixedHeight === null || isNaN(fixedHeight)) {
            const selectedType = window.getSelectedSteelSlidingWindowType ? window.getSelectedSteelSlidingWindowType() : null;
            if (selectedType && selectedType.hasFixedHeight) {
                fixedHeight = 500; // Default
            }
        }
        
        // Validate inputs
        if (!height || !width || height <= 0 || width <= 0) {
            alert('Please enter valid height and width values');
            return null;
        }
        
// Validate fixed height if provided
if (fixedHeight !== null && !isNaN(fixedHeight)) {
    // Check if this is a double fixed type
    const isDoubleFixed = selectedTypeKey === 'steelType3' || 
                         selectedTypeKey === 'steelType6' || 
                         selectedTypeKey === 'steelType9';
    
    // Calculate total fixed height
    const totalFixedHeight = isDoubleFixed ? fixedHeight * 2 : fixedHeight;
    const openableHeight = height - totalFixedHeight;
    
    // Different minimums for single vs double fixed
    const minOpenableHeight = isDoubleFixed ? height * 0.5 : height * 0.6;
    
    if (openableHeight < minOpenableHeight) {
        if (isDoubleFixed) {
            alert(`Fixed height of ${fixedHeight}mm each (${totalFixedHeight}mm total) is too large. The sliding section would be only ${openableHeight}mm (${(openableHeight/height*100).toFixed(0)}% of total). Please select a different design or reduce the 'Fixed Height input'.`);
        } else {
            alert(`Fixed height of ${fixedHeight}mm is too large. The sliding section would be only ${openableHeight}mm (${(openableHeight/height*100).toFixed(0)}% of total). Please select a different design or reduce the 'Fixed Height input'.`);
        }
        return null;
    }
}
        
        console.log('Calculating steel sliding window cost:', {
            height, width, profileColour, selectedTypeKey, fixedHeight, glassType, glassThickness
        });
        
        try {
            const requestData = {
                height,
                width,
                // Steel resolves through its OWN key. The aluminium fields are
                // deliberately not sent, so a steel window can never be silently
                // quoted as an aluminium type1.
                steelSlidingWindowTypeKey: selectedTypeKey,
                fixedHeight: fixedHeight,
                glassType,
                glassThickness,
                // Steel is priced by material GAUGE, not by profile colour, but the
                // colour is still the customer's chosen finish and is recorded with
                // the order (and shown on the cart line).
                profileColour,
                profileGauge,
                // "Exclude glazing?" switch: drops the glass and double tape, and
                // with them their share of the installation charge.
                excludeGlazing: !!(document.getElementById('glazing-toggle')?.checked)
            };
            
            const response = await fetch(`${HEROKU_BACKEND_URL}/api/steel-calculations`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(requestData)
            });
            
            console.log('Response status:', response.status);
            
            if (!response.ok) {
                throw new Error(`Network response was not ok: ${response.status}`);
            }
            
            const data = await response.json();

            
            if (data.success && data.totalCost !== undefined) {
                return {
                    cost: data.totalCost,
                    breakdown: data.breakdown,
                    requestData
                };
            } else {
                throw new Error('Invalid response format from server');
            }
            
        } catch (error) {
            console.error('Error calculating sliding cost:', error);
            alert('Error calculating cost. Please try again.');
            if (error.message.includes('Failed to fetch')) {
                alert('Calculator engine is waking up. Please give it a few seconds.');
            }
            return null;
        }
    }

    // ============================================
    // ALUMINIUM SLIDING DOOR CALCULATION (UPDATED)
    // ============================================
    async function calculateSlidingAluDoorCost() {
        // Get values for sliding doors
        const height = parseInt(document.getElementById('heightId')?.value || 0);
        const width = parseInt(document.getElementById('widthId')?.value || 0);
        const profileColour = document.getElementById('profileColour')?.value || 'white';
        const glassType = document.getElementById('glassType')?.value || 'clear';
        const glassThickness = document.getElementById('glassThickness')?.value || '4mm';
        
        let selectedTypeKey = window.selectedSlidingAluDoorTypeKey || null;
        
        // Log the current selection for debugging
        console.log(`🔑 Selected type key from sliding alu door: ${selectedTypeKey}`);
        
        // If no type selected yet, default to type31
        if (!selectedTypeKey) {
            console.log('⚠️ No sliding alu door type selected, defaulting to type31');
            selectedTypeKey = 'type31';
        }
        
        // Sliding doors are single-fixed or no-fixed only - never double fixed.
        // Derive "needs a fixed height" from the selector metadata rather than a
        // hardcoded list, so the two cannot drift apart.
        const selectedDoorType = window.getSelectedSlidingAluDoorType ? window.getSelectedSlidingAluDoorType() : null;
        const doorHasFixedHeight = !!(selectedDoorType && selectedDoorType.hasFixedHeight);
        
        // Get fixed height if applicable. Track whether the user actually typed a
        // value: the 1800mm minimum is a hard constraint on user input, whereas the
        // 500mm default is always allowed through (it warns instead of blocking).
        let fixedHeight = null;
        let userSuppliedFixedHeight = false;
        const fixedHeightInput = document.getElementById('fixedHeightInput');
        if (fixedHeightInput && fixedHeightInput.value.trim() !== '') {
            const parsedFixedHeight = parseInt(fixedHeightInput.value);
            if (!isNaN(parsedFixedHeight)) {
                fixedHeight = parsedFixedHeight;
                userSuppliedFixedHeight = true;
            }
        }
        
        if (!doorHasFixedHeight) {
            // A no-fixed door type must not carry a stale value from the hidden input
            fixedHeight = null;
            userSuppliedFixedHeight = false;
        } else if (!userSuppliedFixedHeight) {
            // Default: leave a 500mm fixed partition, so openable = height - 500
            fixedHeight = ALU_DOOR_DEFAULT_FIXED_HEIGHT;
        }
        
        // Validate inputs
        if (!height || !width || height <= 0 || width <= 0) {
            alert('Please enter valid height and width values');
            return null;
        }
        
// A door with a fixed partition must leave at least 1800mm of openable height.
// `fixedHeight` is already either the user's value or ALU_DOOR_DEFAULT_FIXED_HEIGHT
// at this point, so this single check covers both the user-supplied and the default
// case. The calculation is denied and the equivalent no-fixed door type is selected
// for the user, who can accept it or switch back and enter a smaller fixed height.
if (doorHasFixedHeight) {
    const openableHeight = height - fixedHeight;
    
    if (openableHeight < ALU_DOOR_MIN_OPENABLE_HEIGHT) {
        const fallbackKey = window.getAluDoorNoFixedFallback
            ? window.getAluDoorNoFixedFallback(selectedTypeKey)
            : null;
        const fallbackType = (fallbackKey && window.selectAluDoorTypeByKey)
            ? window.selectAluDoorTypeByKey(fallbackKey)
            : null;
        
        if (fallbackType) {
            // The substitute is selected before the dialog opens, so the type
            // selector already shows it once the dialog is dismissed.
            alert(`⚠️ Openable door will be very short. A type without a fixed partition has been selected for you, just press the calculate button, OR, change back to your desired design and set a smaller fixed height`);
        } else {
            // Unreachable while every fixed-partition type has a fallback mapping,
            // but kept so a missing mapping degrades to a clear message.
            const maxFixedHeight = height - ALU_DOOR_MIN_OPENABLE_HEIGHT;
            const remedy = maxFixedHeight > 0
                ? `Choose a door type without a fixed partition, or reduce the fixed height to ${maxFixedHeight}mm or less.`
                : `Choose a door type without a fixed partition - at ${height}mm height there is no room for one.`;
            alert(`⚠️ ${userSuppliedFixedHeight ? `Fixed height of ${fixedHeight}mm` : `The default ${fixedHeight}mm fixed partition`} leaves only ${openableHeight}mm openable, below the ${ALU_DOOR_MIN_OPENABLE_HEIGHT}mm minimum for a door. ${remedy}`);
        }
        return null;
    }
}
        
        console.log('Calculating sliding door cost:', {
            height, width, profileColour, selectedTypeKey, fixedHeight, glassType, glassThickness
        });
        
        try {
            const requestData = {
                height,
                width,
                // Doors resolve through their own key; the bridge treats an unknown
                // door key as an error instead of falling back to a window type
                slidingAluDoorTypeKey: selectedTypeKey,
                // Send null when the user did not type a value, so the backend can
                // tell "user asked for X" (validated against the 1800mm minimum)
                // from "use the 500mm default" (allowed, warned about in the UI).
                // The backend resolves null to 500, so the price is unchanged.
                fixedHeight: userSuppliedFixedHeight ? fixedHeight : null,
                glassType,
                glassThickness,
                profileColour
            };
            
            const response = await fetch(`${HEROKU_BACKEND_URL}/api/calculations`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(requestData)
            });
            
            console.log('Response status:', response.status);
            
            if (!response.ok) {
                throw new Error(`Network response was not ok: ${response.status}`);
            }
            
            const data = await response.json();

            
            if (data.success && data.totalCost !== undefined) {
                return {
                    cost: data.totalCost,
                    breakdown: data.breakdown,
                    requestData
                };
            } else {
                throw new Error('Invalid response format from server');
            }
            
        } catch (error) {
            console.error('Error calculating sliding door cost:', error);
            alert('Error calculating sliding door cost. Please try again.');
            if (error.message.includes('Failed to fetch')) {
                alert('Calculator engine is waking up. Please give it a few seconds.');
            }
            return null;
        }
    }

    // ============================================
    // STEEL SLIDING DOOR CALCULATION (UPDATED)
    // ============================================
    async function calculateSteelSlidingDoorCost() {
        // Get values for sliding doors
        const height = parseInt(document.getElementById('heightId')?.value || 0);
        const width = parseInt(document.getElementById('widthId')?.value || 0);
        const profileColour = document.getElementById('profileColour')?.value || 'white';
        const profileGauge = document.getElementById('profileGauge')?.value || '14G_1.9';
        const glassType = document.getElementById('glassType')?.value || 'clear';
        const glassThickness = document.getElementById('glassThickness')?.value || '4mm';
        
        let selectedTypeKey = window.selectedSteelSlidingDoorTypeKey || null;
        
        // Log the current selection for debugging
        console.log(`🔑 Selected type key from sliding alu door: ${selectedTypeKey}`);
        
        // If no type selected yet, default to type31
        if (!selectedTypeKey) {
            console.log('⚠️ No steel sliding door type selected, defaulting to steelType31');
            selectedTypeKey = 'steelType31';
        }
        
        // Sliding doors are single-fixed or no-fixed only - never double fixed.
        // Derive "needs a fixed height" from the selector metadata rather than a
        // hardcoded list, so the two cannot drift apart.
        const selectedSteelSlidingDoorType = window.getSelectedSteelSlidingDoorType ? window.getSelectedSteelSlidingDoorType() : null;
        const doorHasFixedHeight = !!(selectedSteelSlidingDoorType && selectedSteelSlidingDoorType.hasFixedHeight);
        
        // Get fixed height if applicable. Track whether the user actually typed a
        // value: the 1800mm minimum is a hard constraint on user input, whereas the
        // 500mm default is always allowed through (it warns instead of blocking).
        let fixedHeight = null;
        let userSuppliedFixedHeight = false;
        const fixedHeightInput = document.getElementById('fixedHeightInput');
        if (fixedHeightInput && fixedHeightInput.value.trim() !== '') {
            const parsedFixedHeight = parseInt(fixedHeightInput.value);
            if (!isNaN(parsedFixedHeight)) {
                fixedHeight = parsedFixedHeight;
                userSuppliedFixedHeight = true;
            }
        }
        
        if (!doorHasFixedHeight) {
            // A no-fixed door type must not carry a stale value from the hidden input
            fixedHeight = null;
            userSuppliedFixedHeight = false;
        } else if (!userSuppliedFixedHeight) {
            // Default: leave a 500mm fixed partition, so openable = height - 500
            fixedHeight = STEEL_SLIDING_DOOR_DEFAULT_FIXED_HEIGHT;
        }
        
        // Validate inputs
        if (!height || !width || height <= 0 || width <= 0) {
            alert('Please enter valid height and width values');
            return null;
        }
        
// A door with a fixed partition must leave at least 1800mm of openable height.
// `fixedHeight` is already either the user's value or STEEL_SLIDING_DOOR_DEFAULT_FIXED_HEIGHT
// at this point, so this single check covers both the user-supplied and the default
// case. The calculation is denied and the equivalent no-fixed door type is selected
// for the user, who can accept it or switch back and enter a smaller fixed height.
if (doorHasFixedHeight) {
    const openableHeight = height - fixedHeight;
    
    if (openableHeight < STEEL_SLIDING_DOOR_MIN_OPENABLE_HEIGHT) {
        const fallbackKey = window.getSteelSlidingDoorNoFixedFallback
            ? window.getSteelSlidingDoorNoFixedFallback(selectedTypeKey)
            : null;
        const fallbackType = (fallbackKey && window.selectSteelSlidingDoorTypeByKey)
            ? window.selectSteelSlidingDoorTypeByKey(fallbackKey)
            : null;
        
        if (fallbackType) {
            // The substitute is selected before the dialog opens, so the type
            // selector already shows it once the dialog is dismissed.
            alert(`⚠️ Openable door will be very short. A type without a fixed partition has been selected for you, just press the calculate button, OR, change back to your desired design and set a smaller fixed height`);
        } else {
            // Unreachable while every fixed-partition type has a fallback mapping,
            // but kept so a missing mapping degrades to a clear message.
            const maxFixedHeight = height - STEEL_SLIDING_DOOR_MIN_OPENABLE_HEIGHT;
            const remedy = maxFixedHeight > 0
                ? `Choose a door type without a fixed partition, or reduce the fixed height to ${maxFixedHeight}mm or less.`
                : `Choose a door type without a fixed partition - at ${height}mm height there is no room for one.`;
            alert(`⚠️ ${userSuppliedFixedHeight ? `Fixed height of ${fixedHeight}mm` : `The default ${fixedHeight}mm fixed partition`} leaves only ${openableHeight}mm openable, below the ${STEEL_SLIDING_DOOR_MIN_OPENABLE_HEIGHT}mm minimum for a door. ${remedy}`);
        }
        return null;
    }
}
        
        console.log('Calculating sliding door cost:', {
            height, width, profileColour, selectedTypeKey, fixedHeight, glassType, glassThickness
        });
        
        try {
            const requestData = {
                height,
                width,
                // Doors resolve through their own key; the bridge treats an unknown
                // door key as an error instead of falling back to a window type
                steelSlidingDoorTypeKey: selectedTypeKey,
                // Send null when the user did not type a value, so the backend can
                // tell "user asked for X" (validated against the 1800mm minimum)
                // from "use the 500mm default" (allowed, warned about in the UI).
                // The backend resolves null to 500, so the price is unchanged.
                fixedHeight: userSuppliedFixedHeight ? fixedHeight : null,
                glassType,
                glassThickness,
                // Steel is priced by material GAUGE, not by profile colour, but the
                // colour is still the customer's chosen finish and is recorded with
                // the order (and shown on the cart line).
                profileColour,
                profileGauge,
                // "Exclude glazing?" switch: drops the glass and double tape, and
                // with them their share of the installation charge.
                excludeGlazing: !!(document.getElementById('glazing-toggle')?.checked)
            };
            
            const response = await fetch(`${HEROKU_BACKEND_URL}/api/steel-calculations`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(requestData)
            });
            
            console.log('Response status:', response.status);
            
            if (!response.ok) {
                throw new Error(`Network response was not ok: ${response.status}`);
            }
            
            const data = await response.json();

            
            if (data.success && data.totalCost !== undefined) {
                return {
                    cost: data.totalCost,
                    breakdown: data.breakdown,
                    requestData
                };
            } else {
                throw new Error('Invalid response format from server');
            }
            
        } catch (error) {
            console.error('Error calculating sliding door cost:', error);
            alert('Error calculating sliding door cost. Please try again.');
            if (error.message.includes('Failed to fetch')) {
                alert('Calculator engine is waking up. Please give it a few seconds.');
            }
            return null;
        }
    }



    // ============================================
    // TOP-HUNG CALCULATION (EXISTING - UNCHANGED)
    // ============================================
    async function calculateTopHungCost() {
        // Get total window dimensions
        const totalHeight = parseInt(document.getElementById('heightId')?.value || 0);
        const totalWidth = parseInt(document.getElementById('widthId')?.value || 0);
        const profileColour = document.getElementById('profileColour')?.value || 'white';
        const glassType = document.getElementById('glassType')?.value || 'clear';
        const glassThickness = document.getElementById('glassThickness')?.value || '4mm';
        
        // Get top-hung window type - USE the image selector selection
        let topHungWindowType = window.selectedTopHungType || 'doublePanel';
        console.log(`🔑 Selected top-hung type from window: ${topHungWindowType}`);
        
        // If no type selected yet, default to doublePanel
        if (!topHungWindowType) {
            console.log('⚠️ No top-hung type selected, defaulting to doublePanel');
            topHungWindowType = 'doublePanel';
        }
        
        // Get raw vent dimensions (user input or null)
        let rawVentWidth = document.getElementById('topHungVentWidth')?.value;
        let rawVentHeight = document.getElementById('topHungVentHeight')?.value;
        
        rawVentWidth = rawVentWidth ? parseInt(rawVentWidth) : null;
        rawVentHeight = rawVentHeight ? parseInt(rawVentHeight) : null;
        
        if (!totalHeight || !totalWidth || totalHeight <= 0 || totalWidth <= 0) {
            alert('Please enter valid total height and width values');
            return null;
        }
        
        const { validWidth: ventWidth, validHeight: ventHeight } = validateTopHungDimensions(
            topHungWindowType,
            rawVentWidth,
            rawVentHeight,
            totalWidth,
            totalHeight
        );
        
        const usedVentWidth = ventWidth;
        const usedVentHeight = ventHeight;
        
        const ventWidthInput = document.getElementById('topHungVentWidth');
        const ventHeightInput = document.getElementById('topHungVentHeight');
        
        if (ventWidthInput && !isNaN(usedVentWidth)) {
            ventWidthInput.value = usedVentWidth;
        }
        if (ventHeightInput && !isNaN(usedVentHeight)) {
            ventHeightInput.value = usedVentHeight;
        }
        
        if (window.ventClearTimeout) {
            clearTimeout(window.ventClearTimeout);
        }
        
        window.ventClearTimeout = setTimeout(() => {
            const widthInput = document.getElementById('topHungVentWidth');
            const heightInput = document.getElementById('topHungVentHeight');
            
            if (widthInput && !widthInput.hasAttribute('data-user-interacted')) {
                widthInput.value = '';
            }
            if (heightInput && !heightInput.hasAttribute('data-user-interacted')) {
                heightInput.value = '';
            }
            
            setTimeout(() => {
                if (widthInput) widthInput.removeAttribute('data-user-interacted');
                if (heightInput) heightInput.removeAttribute('data-user-interacted');
            }, 1000);
        }, 4000);
        
        const addInteractionListener = (input) => {
            if (!input) return;
            if (input.hasAttribute('data-listener-added')) return;
            
            const markInteraction = () => {
                input.setAttribute('data-user-interacted', 'true');
                if (window.ventClearTimeout) {
                    clearTimeout(window.ventClearTimeout);
                    window.ventClearTimeout = null;
                }
            };
            
            input.addEventListener('focus', markInteraction);
            input.addEventListener('input', markInteraction);
            input.setAttribute('data-listener-added', 'true');
        };
        
        addInteractionListener(ventWidthInput);
        addInteractionListener(ventHeightInput);
        
        console.log('Calculating top-hung window cost:', {
            totalHeight, totalWidth, 
            usedVentWidth, usedVentHeight,
            topHungWindowType, glassType, glassThickness
        });
        
        try {
            const requestData = {
                totalHeight,
                totalWidth,
                ventWidth: usedVentWidth,
                ventHeight: usedVentHeight,
                topHungWindowType,
                glassType,
                glassThickness,
                profileColour
            };
            
            const response = await fetch(`${HEROKU_BACKEND_URL}/api/calculations`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(requestData)
            });
            
            console.log('Response status:', response.status);
            
            if (!response.ok) {
                throw new Error(`Network response was not ok: ${response.status}`);
            }
            
            const data = await response.json();

            
            if (data.success && data.totalCost !== undefined) {
                return {
                    cost: data.totalCost,
                    breakdown: data.breakdown,
                    requestData
                };
            } else {
                throw new Error('Invalid response format from server');
            }
            
        } catch (error) {
            console.error('Error calculating top-hung cost:', error);
            if (window.ventClearTimeout) {
                clearTimeout(window.ventClearTimeout);
                window.ventClearTimeout = null;
            }
            alert('Error calculating cost. Please try again.');
            return null;
        }
    }

    // ============================================
    // CASEMENT CALCULATION (EXISTING - UNCHANGED)
    // ============================================
    async function calculateCasementCost() {
        // Get total window dimensions
        const totalHeight = parseInt(document.getElementById('heightId')?.value || 0);
        const totalWidth = parseInt(document.getElementById('widthId')?.value || 0);
        const profileColour = document.getElementById('profileColour')?.value || 'white';
        const glassType = document.getElementById('glassType')?.value || 'clear';
        const glassThickness = document.getElementById('glassThickness')?.value || '6mm';
        
        const ventWidthInput = document.getElementById('ventWidth')?.value;
        const ventHeightInput = document.getElementById('ventHeight')?.value;
        
        let ventWidth, ventHeight;
        
        if (ventWidthInput && ventWidthInput.trim() !== '') {
            ventWidth = parseInt(ventWidthInput);
            if (isNaN(ventWidth)) ventWidth = undefined;
        } else {
            ventWidth = undefined;
        }
        
        if (ventHeightInput && ventHeightInput.trim() !== '') {
            ventHeight = parseInt(ventHeightInput);
            if (isNaN(ventHeight)) ventHeight = undefined;
        } else {
            ventHeight = undefined;
        }
        
        let casementType = 'c-type1';
        const selectedImage = document.querySelector('.image-option.selected');
        if (selectedImage) {
            casementType = selectedImage.dataset.type || 'c-type1';
        }
        
        if (!totalHeight || !totalWidth || totalHeight <= 0 || totalWidth <= 0) {
            alert('Please enter valid total height and width values');
            return null;
        }
        
        const validationResult = validateVentDimensions(
            casementType, 
            ventWidth, 
            ventHeight, 
            totalWidth, 
            totalHeight
        );
        
        const finalVentWidth = validationResult.validWidth;
        const finalVentHeight = validationResult.validHeight;
        
        console.log('Calculating casement window cost:', {
            totalHeight, totalWidth, finalVentWidth, finalVentHeight, 
            casementType, glassType, glassThickness
        });
        
        try {
            const requestData = {
                totalHeight,
                totalWidth,
                glassType,
                glassThickness,
                profileColour,
                casementType,
                ventWidth: finalVentWidth,
                ventHeight: finalVentHeight
            };
            
            const response = await fetch(`${HEROKU_BACKEND_URL}/api/calculations`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(requestData)
            });
            
            if (!response.ok) {
                const errorData = await response.json();
                throw new Error(errorData.error || `Network response was not ok: ${response.status}`);
            }
            
            const data = await response.json();
            
            if (data.success && data.totalCost !== undefined) {
                return {
                    cost: data.totalCost,
                    breakdown: data.breakdown,
                    requestData
                };
            } else {
                throw new Error('Invalid response format from server');
            }
            
        } catch (error) {
            console.error('Error calculating casement cost:', error);
            alert('Error calculating cost. Please try again.');
            if (error.message.includes('Failed to fetch')) {
                alert('Calculator engine is waking up. Please give it a few seconds.');
            }
            return null;
        }
    }

    // ============================================
    // CALCULATE COST (MAIN ENTRY POINT)
    // ============================================
    async function calculateCost(pageType) {
        console.log(`Calculate cost button clicked for ${pageType} page`);
        
        let result;
        
        switch(pageType) {
            case 'topHung':
                result = await calculateTopHungCost();
                break;
            case 'casement':
                result = await calculateCasementCost();
                break;
            case 'slidingAluDoors':
                result = await calculateSlidingAluDoorCost();
                break;
            case 'steelSlidingDoors':
                result = await calculateSteelSlidingDoorCost();
                break;
            case 'steelSlidingWindows':
                result = await calculateSteelSlidingWindowCost();
                break;
            case 'blinds':
                result = await calculateWindowBlindsCost();
                break;
            case 'bathroomDoors':
                result = await calculateBathroomDoorsCost();
                break;
            case 'sliding':
            default:
                result = await calculateSlidingCost();
                break;
        }
        
        if (result && result.cost) {
            cost = result.cost;
            document.getElementById('cost').value = `KSh ${cost.toLocaleString()}`;
            
            window.lastCalculation = {
                ...result.requestData,
                cost: result.cost,
                breakdown: result.breakdown || {}
            };
        }
    }

    // ============================================
    // WINDOW BLINDS CALCULATION (area-priced)
    // ============================================
    async function calculateWindowBlindsCost() {
        const height = parseInt(document.getElementById('heightId')?.value || 0);
        const width = parseInt(document.getElementById('widthId')?.value || 0);
        const blindTypeKey = window.selectedWindowBlindTypeKey || null;

        // The installation switch defaults to ON; only an explicit untick
        // removes it from the quote.
        const installationToggle = document.getElementById('installation-toggle');
        const installation = installationToggle ? installationToggle.checked : true;

        if (!blindTypeKey) {
            alert('Please select a blind design');
            return null;
        }

        if (!height || !width || height <= 0 || width <= 0) {
            alert('Please enter valid height and width values');
            return null;
        }

        // Mirrors the backend guard: no side may be 100mm or less.
        if (height <= 100 || width <= 100) {
            alert('Height and width must each be greater than 100mm');
            return null;
        }

        // The colour/pattern is recorded with the order but does not affect the
        // price, so it is captured for the cart rather than the calculation.
        const fabricColour = document.getElementById('verticalBlindsFabricColour')?.value || null;
        const zebraPattern = document.getElementById('zebraRollerBlindsPattern')?.value || null;
        const plainColour = document.getElementById('plainRollerBlindsColour')?.value || null;

        let blindColour = null;
        if (blindTypeKey === 'bType1' || blindTypeKey === 'bType2') {
            blindColour = fabricColour;
        } else if (blindTypeKey === 'bType3') {
            blindColour = zebraPattern;
        } else if (blindTypeKey === 'bType4') {
            blindColour = plainColour;
        }

        console.log('Calculating window blinds cost:', {
            height, width, blindTypeKey, installation, blindColour
        });

        try {
            const requestData = {
                height,
                width,
                blindTypeKey,
                installation
            };

            const response = await fetch(`${HEROKU_BACKEND_URL}/api/calculations`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(requestData)
            });

            console.log('Response status:', response.status);

            if (!response.ok) {
                // Surface the server's own message (e.g. dimension validation).
                let serverMessage = '';
                try {
                    const errorBody = await response.json();
                    serverMessage = errorBody?.message || errorBody?.error || '';
                } catch (_) { /* non-JSON error body */ }
                throw new Error(serverMessage || `Network response was not ok: ${response.status}`);
            }

            const data = await response.json();

            if (data.success && data.totalCost !== undefined) {
                return {
                    cost: data.totalCost,
                    breakdown: data.breakdown,
                    requestData: {
                        ...requestData,
                        blindColour,
                        blindTypeValue: window.selectedWindowBlindType || null
                    }
                };
            } else {
                throw new Error('Invalid response format from server');
            }

        } catch (error) {
            console.error('Error calculating window blinds cost:', error);
            alert(`Error calculating cost: ${error.message}`);
            if (error.message.includes('Failed to fetch')) {
                alert('Calculator engine is waking up. Please give it a few seconds.');
            }
            return null;
        }
    }

    // ============================================
    // VALIDATION FUNCTIONS (EXISTING)
    // ============================================
    function validateVentDimensions(casementType, rawVentWidth, rawVentHeight, totalWidth, totalHeight) {
        let validWidth = rawVentWidth;
        let validHeight = rawVentHeight;
        let warnings = [];
        let appliedDefaults = [];
        
        // Check if user actually provided values
        const hasUserWidth = rawVentWidth !== undefined && !isNaN(rawVentWidth) && rawVentWidth > 0;
        const hasUserHeight = rawVentHeight !== undefined && !isNaN(rawVentHeight) && rawVentHeight > 0;
        
        console.log('Validating vent dimensions:', { casementType, hasUserWidth, hasUserHeight, rawVentWidth, rawVentHeight });
        
        switch(casementType) {
            case 'c-type1': // Single casement with fixed side vents
                // Width validation: default 600, min 300, max 1000
                if (!hasUserWidth) {
                    validWidth = 600;
                    appliedDefaults.push('Vent width set to default 600mm');
                } else {
                    if (rawVentWidth < 300) {
                        validWidth = 300;
                        warnings.push(`Vent width of ${rawVentWidth}mm is too small (minimum 300mm). Adjusted to 300mm.`);
                    } else if (rawVentWidth > 1000) {
                        validWidth = 1000;
                        warnings.push(`Vent width of ${rawVentWidth}mm is too large (maximum 1000mm). Adjusted to 1000mm.`);
                    } else {
                        validWidth = rawVentWidth;
                    }
                }
                
                // Height validation: default 30% of totalHeight, min 300, max 40% of totalHeight or 800mm max
                const defaultHeight = Math.max(300, totalHeight * 0.3);
                const maxHeight = Math.min(totalHeight * 0.4, 800); // Cap at 40% of height or 800mm
                
                if (!hasUserHeight) {
                    validHeight = Math.round(defaultHeight);
                    appliedDefaults.push(`Vent height set to default ${Math.round(defaultHeight)}mm (30% of total height)`);
                } else {
                    if (rawVentHeight < 300) {
                        validHeight = 300;
                        warnings.push(`Vent height of ${rawVentHeight}mm is too small (minimum 300mm). Adjusted to 300mm.`);
                    } else if (rawVentHeight > maxHeight) {
                        validHeight = Math.round(maxHeight);
                        warnings.push(`Vent height of ${rawVentHeight}mm is too large for this window type (maximum ${Math.round(maxHeight)}mm). Adjusted to ${Math.round(maxHeight)}mm.`);
                    } else {
                        validHeight = rawVentHeight;
                    }
                }
                break;
                
            case 'c-type2': // Double casement (French style)
                // Width validation
                if (!hasUserWidth) {
                    validWidth = 600;
                    appliedDefaults.push('Vent width per panel set to default 600mm');
                } else {
                    if (rawVentWidth < 300) {
                        validWidth = 300;
                        warnings.push(`Vent width of ${rawVentWidth}mm is too small (minimum 300mm). Adjusted to 300mm.`);
                    } else if (rawVentWidth > 1000) {
                        validWidth = 1000;
                        warnings.push(`Vent width of ${rawVentWidth}mm is too large (maximum 1000mm). Adjusted to 1000mm.`);
                    } else {
                        validWidth = rawVentWidth;
                    }
                }
                
                // Height validation: default 60% of totalHeight, min 600, max 1200
                const defaultHeight2 = Math.max(600, Math.min(1200, totalHeight * 0.6));
                if (!hasUserHeight) {
                    validHeight = Math.round(defaultHeight2);
                    appliedDefaults.push(`Vent height set to default ${Math.round(defaultHeight2)}mm (60% of total height, max 1200mm)`);
                } else {
                    if (rawVentHeight < 600) {
                        validHeight = 600;
                        warnings.push(`Vent height of ${rawVentHeight}mm is too small (minimum 600mm). Adjusted to 600mm.`);
                    } else if (rawVentHeight > 1200) {
                        validHeight = 1200;
                        warnings.push(`Vent height of ${rawVentHeight}mm is too large (maximum 1200mm). Adjusted to 1200mm.`);
                    } else {
                        validHeight = rawVentHeight;
                    }
                }
                break;
                
            case 'c-type3': // Casement with fixed top light
                if (!hasUserWidth) {
                    validWidth = 600;
                    appliedDefaults.push('Vent width set to default 600mm');
                } else {
                    if (rawVentWidth < 300) {
                        validWidth = 300;
                        warnings.push(`Vent width of ${rawVentWidth}mm is too small (minimum 300mm). Adjusted to 300mm.`);
                    } else if (rawVentWidth > 1000) {
                        validWidth = 1000;
                        warnings.push(`Vent width of ${rawVentWidth}mm is too large (maximum 1000mm). Adjusted to 1000mm.`);
                    } else {
                        validWidth = rawVentWidth;
                    }
                }
                
                const defaultHeight3 = Math.max(400, Math.min(1200, totalHeight * 0.5));
                if (!hasUserHeight) {
                    validHeight = Math.round(defaultHeight3);
                    appliedDefaults.push(`Vent height set to default ${Math.round(defaultHeight3)}mm (50% of total height, max 1200mm)`);
                } else {
                    if (rawVentHeight < 400) {
                        validHeight = 400;
                        warnings.push(`Vent height of ${rawVentHeight}mm is too small (minimum 400mm). Adjusted to 400mm.`);
                    } else if (rawVentHeight > 1200) {
                        validHeight = 1200;
                        warnings.push(`Vent height of ${rawVentHeight}mm is too large (maximum 1200mm). Adjusted to 1200mm.`);
                    } else {
                        validHeight = rawVentHeight;
                    }
                }
                break;
                
            case 'c-type4': // Casement with top transom and side lights
                if (!hasUserWidth) {
                    validWidth = 600;
                    appliedDefaults.push('Vent width set to default 600mm');
                } else {
                    if (rawVentWidth < 300) {
                        validWidth = 300;
                        warnings.push(`Vent width of ${rawVentWidth}mm is too small (minimum 300mm). Adjusted to 300mm.`);
                    } else if (rawVentWidth > 1000) {
                        validWidth = 1000;
                        warnings.push(`Vent width of ${rawVentWidth}mm is too large (maximum 1000mm). Adjusted to 1000mm.`);
                    } else {
                        validWidth = rawVentWidth;
                    }
                }
                
                const defaultHeight4 = Math.max(600, Math.min(1200, totalHeight * 0.6));
                if (!hasUserHeight) {
                    validHeight = Math.round(defaultHeight4);
                    appliedDefaults.push(`Vent height set to default ${Math.round(defaultHeight4)}mm (60% of total height, max 1200mm)`);
                } else {
                    if (rawVentHeight < 600) {
                        validHeight = 600;
                        warnings.push(`Vent height of ${rawVentHeight}mm is too small (minimum 600mm). Adjusted to 600mm.`);
                    } else if (rawVentHeight > 1200) {
                        validHeight = 1200;
                        warnings.push(`Vent height of ${rawVentHeight}mm is too large (maximum 1200mm). Adjusted to 1200mm.`);
                    } else {
                        validHeight = rawVentHeight;
                    }
                }
                break;
                
            case 'c-type5': // Fixed window (non-operable)
            case 'c-type6': // 4-panel casement (2x2 grid)
            case 'c-type7': // Top-hung casement (awning)
                if (!hasUserWidth) {
                    validWidth = 600;
                    appliedDefaults.push('Vent width set to default 600mm');
                } else {
                    if (rawVentWidth < 300) {
                        validWidth = 300;
                        warnings.push(`Vent width of ${rawVentWidth}mm is too small (minimum 300mm). Adjusted to 300mm.`);
                    } else if (rawVentWidth > 1000) {
                        validWidth = 1000;
                        warnings.push(`Vent width of ${rawVentWidth}mm is too large (maximum 1000mm). Adjusted to 1000mm.`);
                    } else {
                        validWidth = rawVentWidth;
                    }
                }
                
                const defaultHeight5 = Math.max(300, totalHeight * 0.3);
                const maxHeight5 = Math.min(totalHeight * 0.4, 800);
                
                if (!hasUserHeight) {
                    validHeight = Math.round(defaultHeight5);
                    appliedDefaults.push(`Vent height set to default ${Math.round(defaultHeight5)}mm (30% of total height)`);
                } else {
                    if (rawVentHeight < 300) {
                        validHeight = 300;
                        warnings.push(`Vent height of ${rawVentHeight}mm is too small (minimum 300mm). Adjusted to 300mm.`);
                    } else if (rawVentHeight > maxHeight5) {
                        validHeight = Math.round(maxHeight5);
                        warnings.push(`Vent height of ${rawVentHeight}mm is too large for this window type (maximum ${Math.round(maxHeight5)}mm). Adjusted to ${Math.round(maxHeight5)}mm.`);
                    } else {
                        validHeight = rawVentHeight;
                    }
                }
                break;
                
            default:
                if (!hasUserWidth) validWidth = 600;
                if (!hasUserHeight) validHeight = 600;
                if (hasUserWidth) validWidth = Math.min(1000, Math.max(300, rawVentWidth));
                if (hasUserHeight) validHeight = Math.max(300, rawVentHeight);
        }
        
    // Display info messages with fade effect
    if (appliedDefaults.length > 0) {
        const infoDiv = document.getElementById('vent-info');
        if (infoDiv) {
            // Clear existing content
            infoDiv.innerHTML = '';
            
            // Add each message with fade class
            appliedDefaults.forEach(message => {
                const messageDiv = document.createElement('div');
                messageDiv.className = 'fade-message';
                messageDiv.textContent = `ℹ️ ${message}`;
                infoDiv.appendChild(messageDiv);
            });
            
            // Remove after animation completes (3 seconds)
            setTimeout(() => {
                if (infoDiv) infoDiv.innerHTML = '';
            }, 12000);
        }
    }
    
    // Display warning messages with fade effect
    if (warnings.length > 0) {
        const warningDiv = document.getElementById('vent-warnings');
        if (warningDiv) {
            // Clear existing content
            warningDiv.innerHTML = '';
            
            // Add each message with fade class
            warnings.forEach(message => {
                const messageDiv = document.createElement('div');
                messageDiv.className = 'fade-message';
                messageDiv.textContent = `⚠️ ${message}`;
                warningDiv.appendChild(messageDiv);
            });
            
            // Remove after animation completes (3 seconds)
            setTimeout(() => {
                if (warningDiv) warningDiv.innerHTML = '';
            }, 12000);
        }
    }
        
        console.log('Validation result:', { validWidth, validHeight, warnings, appliedDefaults });
        
        return { validWidth, validHeight };
    }

    function validateTopHungDimensions(topHungWindowType, rawVentWidth, rawVentHeight, totalWidth, totalHeight) {
        let validWidth = rawVentWidth;
        let validHeight = rawVentHeight;
        let warnings = [];
        let appliedDefaults = [];
        
        let showWidthInput = false;
        let showHeightInput = false;
        
        // Use the new container IDs
        const ventInputsContainer = document.getElementById('ventInputsContainer');
        const ventWidthInputContainer = document.getElementById('ventWidthContainer');
        const ventHeightInputContainer = document.getElementById('ventHeightContainer');
        
    switch(topHungWindowType) {
        case 'singlePanel': // TYPE 13 - Full width & height
            showWidthInput = false;
            showHeightInput = false;
            validWidth = totalWidth;
            validHeight = totalHeight;
            
            // Validate total dimensions
            if (totalWidth < 200) {
                warnings.push(`Window's width cannot be less than 200mm - current: ${totalWidth}mm`);
            }
            if (totalWidth > 1500) {
                warnings.push(`Window's width cannot exceed 1500mm - current: ${totalWidth}mm`);
            }
            if (totalHeight < 200) {
                warnings.push(`Window'sheight cannot be less than 200mm - current: ${totalHeight}mm`);
            }
            if (totalHeight > 1400) {
                warnings.push(`Window'sheight cannot exceed 1400mm - current: ${totalHeight}mm`);
            }
            break;
            
        case 'doublePanel': // TYPE 14 - Full width, height adjustable
            showWidthInput = false;
            showHeightInput = true;
            validWidth = totalWidth;
            
            const defaultHeight14 = Math.max(200, totalHeight * 0.5);
            if (!validHeight || isNaN(validHeight)) {
                validHeight = Math.round(defaultHeight14);
                appliedDefaults.push(`Vent height set to default ${validHeight}mm (50% of total height)`);
            } else {
                const maxHeight14 = totalHeight * 0.7;
                if (validHeight < 200) {
                    validHeight = 200;
                    warnings.push('Vent height cannot be less than 200mm - adjusted to 200mm');
                }
                if (validHeight > maxHeight14) {
                    validHeight = Math.round(maxHeight14);
                    warnings.push(`Vent height cannot exceed ${Math.round(maxHeight14)}mm (70% of total) - adjusted`);
                }
            }
            
            // Validate totalWidth
            if (totalWidth < 200) {
                warnings.push(`Window's width cannot be less than 200mm - current: ${totalWidth}mm`);
            }
            if (totalWidth > 1500) {
                warnings.push(`Window's width cannot exceed 1500mm - current: ${totalWidth}mm`);
            }
            break;
            
        case 'customLight': // TYPE 15 - Both width and height adjustable
            showWidthInput = true;
            showHeightInput = true;
            
            // Vent Width: default 40% of totalWidth, constraints min 300, max 40% of totalWidth
            const defaultWidth15 = Math.max(300, totalWidth * 0.4);
            if (!validWidth || isNaN(validWidth)) {
                validWidth = Math.round(defaultWidth15);
                appliedDefaults.push(`Vent width set to default ${validWidth}mm (40% of total width)`);
            } else {
                const maxWidth15 = totalWidth * 0.4;
                if (validWidth < 300) {
                    validWidth = 300;
                    warnings.push('Vent width cannot be less than 300mm - adjusted to 300mm');
                }
                if (validWidth > maxWidth15) {
                    validWidth = Math.round(maxWidth15);
                    warnings.push(`Vent width cannot exceed ${Math.round(maxWidth15)}mm (40% of total width) - adjusted`);
                }
            }
            
            // Vent Height: default 50% of totalHeight, constraints 200 to 80% of totalHeight
            const defaultHeight15 = Math.max(200, totalHeight * 0.5);
            if (!validHeight || isNaN(validHeight)) {
                validHeight = Math.round(defaultHeight15);
                appliedDefaults.push(`Vent height set to default ${validHeight}mm (50% of total height)`);
            } else {
                const maxHeight15 = totalHeight * 0.8;
                if (validHeight < 200) {
                    validHeight = 200;
                    warnings.push('Vent height cannot be less than 200mm - adjusted to 200mm');
                }
                if (validHeight > maxHeight15) {
                    validHeight = Math.round(maxHeight15);
                    warnings.push(`Vent height cannot exceed ${Math.round(maxHeight15)}mm (80% of total height) - adjusted`);
                }
            }
            break;
            
        case 'centerHung': // TYPE 16 - Full width, height adjustable
            showWidthInput = false;
            showHeightInput = true;
            validWidth = totalWidth;
            
            // Height: default 60% of total, constraints 300 to 80% of total
            const defaultHeight16 = Math.max(300, totalHeight * 0.6);
            if (!validHeight || isNaN(validHeight)) {
                validHeight = Math.round(defaultHeight16);
                appliedDefaults.push(`Vent height set to default ${validHeight}mm (60% of total height)`);
            } else {
                const maxHeight16 = totalHeight * 0.8;
                if (validHeight < 300) {
                    validHeight = 300;
                    warnings.push('Vent height cannot be less than 300mm - adjusted to 300mm');
                }
                if (validHeight > maxHeight16) {
                    validHeight = Math.round(maxHeight16);
                    warnings.push(`Vent height cannot exceed ${Math.round(maxHeight16)}mm (80% of total) - adjusted`);
                }
            }
            
            // Validate totalWidth
            if (totalWidth < 200) {
                warnings.push(`Window's width cannot be less than 200mm - current: ${totalWidth}mm`);
            }
            if (totalWidth > 1500) {
                warnings.push(`Window's width cannot exceed 1500mm - current: ${totalWidth}mm`);
            }
            break;
            
        case 'fixedLight': // TYPE 17
        case 'fixedLight2': // TYPE 18
            showWidthInput = true;
            showHeightInput = true;
            
            if (!validWidth || isNaN(validWidth)) {
                validWidth = 600;
                appliedDefaults.push('Vent width set to default 600mm');
            } else {
                if (validWidth < 300) {
                    validWidth = 300;
                    warnings.push('Vent width cannot be less than 300mm - adjusted to 300mm');
                }
                if (validWidth > 1000) {
                    validWidth = 1000;
                    warnings.push('Vent width cannot exceed 1000mm - adjusted to 1000mm');
                }
            }
            
            const defaultHeight17 = Math.max(300, totalHeight * 0.6);
            if (!validHeight || isNaN(validHeight)) {
                validHeight = Math.round(defaultHeight17);
                appliedDefaults.push(`Vent height set to default ${validHeight}mm (60% of total height)`);
            } else {
                const maxHeight17 = totalHeight * 0.8;
                if (validHeight < 300) {
                    validHeight = 300;
                    warnings.push('Vent height cannot be less than 300mm - adjusted to 300mm');
                }
                if (validHeight > maxHeight17) {
                    validHeight = Math.round(maxHeight17);
                    warnings.push(`Vent height cannot exceed ${Math.round(maxHeight17)}mm (80% of total) - adjusted`);
                }
            }
            break;
            
        default:
            // This should never happen, but provide safe defaults
            showWidthInput = true;
            showHeightInput = true;
            if (!validWidth || isNaN(validWidth)) validWidth = 600;
            if (!validHeight || isNaN(validHeight)) validHeight = 600;
    }
    
    // Show/hide the entire vent inputs container if both are hidden
    if (ventInputsContainer) {
        const shouldShowContainer = showWidthInput || showHeightInput;
        ventInputsContainer.style.display = shouldShowContainer ? 'block' : 'none';
        // Also toggle the fixed-height-input-container class for styling
        if (shouldShowContainer) {
            ventInputsContainer.classList.add('visible');
        } else {
            ventInputsContainer.classList.remove('visible');
        }
        console.log(`📦 Container visibility: ${shouldShowContainer ? 'SHOW' : 'HIDE'}`);
    }
    
    // Show/hide individual input containers
    if (ventWidthInputContainer) {
        ventWidthInputContainer.style.display = showWidthInput ? 'block' : 'none';
        console.log(`📏 Width input visibility: ${showWidthInput ? 'SHOW' : 'HIDE'}`);
    }
    
    if (ventHeightInputContainer) {
        ventHeightInputContainer.style.display = showHeightInput ? 'block' : 'none';
        console.log(`📏 Height input visibility: ${showHeightInput ? 'SHOW' : 'HIDE'}`);
    }
    
    // Update help text
    const widthHelp = document.getElementById('ventWidthHelp');
    const heightHelp = document.getElementById('ventHeightHelp');
    if (widthHelp && heightHelp) {
        switch(topHungWindowType) {
            case 'singlePanel':
                widthHelp.textContent = 'not adjustable)';
                heightHelp.textContent = 'not adjustable)';
                break;
            case 'doublePanel':
                widthHelp.textContent = '(not adjustable)';
                heightHelp.textContent = 'Leave blank for auto.';
                break;
            case 'customLight':
                widthHelp.textContent = 'Leave blank for auto.';
                heightHelp.textContent = 'Leave blank for auto.';
                break;
            case 'centerHung':
                widthHelp.textContent = 'Leave blank for auto.';
                heightHelp.textContent = 'Leave blank for auto.';
                break;
            default:
                widthHelp.textContent = 'Leave blank for auto.';
                heightHelp.textContent = 'Leave blank for auto.';
        }
    }
    
    // Display messages
    if (appliedDefaults.length > 0) {
        const infoDiv = document.getElementById('top-hung-vent-info');
        if (infoDiv) {
            infoDiv.innerHTML = appliedDefaults.map(d => `<div class="info">ℹ️ ${d}</div>`).join('');
            setTimeout(() => { if (infoDiv) infoDiv.innerHTML = ''; }, 5000);
        }
    }
    
    if (warnings.length > 0) {
        const warningDiv = document.getElementById('top-hung-vent-warnings');
        if (warningDiv) {
            warningDiv.innerHTML = warnings.map(w => `<div class="warning">⚠️ ${w}</div>`).join('');
            setTimeout(() => { if (warningDiv) warningDiv.innerHTML = ''; }, 5000);
        }
    }

        
        return { validWidth, validHeight };
    }

    // Add event listeners for height and width changes to update vent fields.
    // TOP-HUNG ONLY: this validator decides which vent inputs are visible. On any
    // other page window.selectedTopHungType is undefined, so the 'doublePanel'
    // fallback used to run and set showWidthInput = false - which is exactly what
    // made #ventWidth vanish on the casement page after typing a measurement and
    // then blurring (the 'change' event).
    const heightId = document.getElementById('heightId');
    const widthId = document.getElementById('widthId');

    if (currentPage === 'topHung' && heightId) {
        heightId.addEventListener('change', function() {
            const totalHeight = parseInt(this.value || 0);
            const totalWidth = parseInt(document.getElementById('widthId')?.value || 0);
            const selectedType = window.selectedTopHungType || 'doublePanel';
            
            if (typeof validateTopHungDimensions === 'function') {
                validateTopHungDimensions(
                    selectedType,
                    null, null,
                    totalWidth || 0,
                    totalHeight || 0
                );
            }
        });
    }

    if (currentPage === 'topHung' && widthId) {
        widthId.addEventListener('change', function() {
            const totalWidth = parseInt(this.value || 0);
            const totalHeight = parseInt(document.getElementById('heightId')?.value || 0);
            const selectedType = window.selectedTopHungType || 'doublePanel';
            
            if (typeof validateTopHungDimensions === 'function') {
                validateTopHungDimensions(
                    selectedType,
                    null, null,
                    totalWidth || 0,
                    totalHeight || 0
                );
            }
        });
    }

    // ============================================
    // UPDATE FUNCTIONS
    // ============================================
    // Which folder a preview image lives in, by its type number. Mirrors the
    // layout of img/previewLabels/ (and img/type-select-images/).
    function getPreviewFolder(imageName) {
        const name = String(imageName || '');

        // Each family keeps its own filename convention.
        if (/^c-type\d+$/.test(name))           return 'casementTypes/';
        if (/^bType\d+$/.test(name))            return 'windowBlindsTypes/';
        if (/^chinaSeriesType\d+$/.test(name))  return 'bathroomDoorTypes/';
        if (/^steelType\d+(-no-glazing)?$/.test(name)) {
            const steelType = Number(name.match(/^steelType(\d+)/)[1]);
            return (steelType === 31 || steelType === 32 || steelType === 37 || steelType === 38)
                ? 'steelSlidingDoorTypes/'
                : 'steelSlidingWindowTypes/';
        }

        // Plain type-N: 1-12 sliding, 13-19 top-hung, 31-52 aluminium doors.
        const match = /^type-(\d+)$/.exec(name);
        if (!match) return 'slidingTypes/';
        const n = Number(match[1]);
        if (n <= 12) return 'slidingTypes/';
        if (n <= 19) return 'topHungTypes/';
        return 'slidingAluDoorTypes/';
    }

    function updatePreview() {
        console.log('Updating preview');
        
        const currentPage = getCurrentPageType();

        // Steel and the china series own their preview art: selectJs sets it from
        // img/previewLabels/<family>/ on every selection (and on the glazing
        // toggle). Falling through to the maps below would overwrite it with the
        // aluminium type-1 default on every recalculation.
        if (currentPage === 'steelSlidingWindows'
            || currentPage === 'steelSlidingDoors'
            || currentPage === 'bathroomDoors') {
            return;
        }

        const noOfPanels = document.getElementById('noOfPanels')?.value || '2';
        const fixedPartition = document.getElementById('fixedPartition')?.value || 'noPartition';
        // REMOVE this: const topHungWindowType = document.getElementById('topHungWindowType')?.value;
        
        let imageName = 'type-1'; // default
        
        if (currentPage === 'topHung') {
            // Handle top-hung windows - USE the image selector selection
            const selectedTopHungType = window.selectedTopHungType || null;
            console.log(`🔄 updatePreview: selectedTopHungType from window: ${selectedTopHungType}`);
            
            // Map selected type to image name
            const topHungPreviewMap = {
                'singlePanel': 'type-13',
                'doublePanel': 'type-14',
                'customLight': 'type-15',
                'centerHung': 'type-16',
                'fixedLight': 'type-69',
                'fixedLight2': 'type-69'
            };
            
            if (selectedTopHungType && topHungPreviewMap[selectedTopHungType]) {
                imageName = topHungPreviewMap[selectedTopHungType];
                console.log(`🔄 updatePreview: Using image selector mapping: ${selectedTopHungType} -> ${imageName}`);
            } else {
                // Fallback to default
                imageName = 'type-13';
            }

        } else if (currentPage === 'casement') {
            // Handle casement windows
            const selectedImage = document.querySelector('.image-option.selected');
            console.log('Selected casement image:', selectedImage);
            
            if (selectedImage) {
                const casementType = selectedImage.dataset.type;
                console.log('Casement type selected:', casementType);
                
                // Casement preview art is named c-type1..c-type7 (not type-70+).
                  imageName = casementType || 'c-type1';
            } else {
                imageName = 'c-type1';
            }
        } else if (currentPage === 'sliding') {
            // Handle sliding windows - FIRST try the image selector (new method)
            const selectedTypeKey = window.selectedSlidingTypeKey || null;
            console.log(`🔄 updatePreview: selectedTypeKey from window: ${selectedTypeKey}`);
            
            // Map typeKey to preview image name (NEW method)
            const slidingPreviewMap = {
                'type1': 'type-1',
                'type2': 'type-2',
                'type3': 'type-3',
                'type4': 'type-4',
                'type5': 'type-5',
                'type6': 'type-6',
                'type7': 'type-7',
                'type8': 'type-8',
                'type9': 'type-9',
                'type10': 'type-10',
                'type11': 'type-11',
                'type12': 'type-12'
            };
            
            // If we have a valid selectedTypeKey from the image selector, use it
            if (selectedTypeKey && slidingPreviewMap[selectedTypeKey]) {
                imageName = slidingPreviewMap[selectedTypeKey];
                console.log(`🔄 updatePreview: Using image selector mapping: ${selectedTypeKey} -> ${imageName}`);
            } else {
                // FALLBACK: Legacy mapping (keep for backward compatibility)
                console.log('🔄 updatePreview: Falling back to legacy mapping (dropdown selectors)');
                if (noOfPanels === '2') {
                    if (fixedPartition === 'noPartition') imageName = 'type-1';
                    else if (fixedPartition === 'doubleFixed') imageName = 'type-3';
                    else if (fixedPartition === 'fixedTop') imageName = 'type-2';
                    else if (fixedPartition === 'fixedBottom') imageName = 'type-2';
                    else if (fixedPartition === 'openAbleTopFxBtm') imageName = 'type-10';
                    else if (fixedPartition === 'openAbleTop') imageName = 'type-69';
                } else if (noOfPanels === '3') {
                    if (fixedPartition === 'noPartition') imageName = 'type-4';
                    else if (fixedPartition === 'doubleFixed') imageName = 'type-6';
                    else if (fixedPartition === 'fixedTop') imageName = 'type-5';
                    else if (fixedPartition === 'fixedBottom') imageName = 'type-5';
                    else if (fixedPartition === 'openAbleTopFxBtm') imageName = 'type-11';
                    else if (fixedPartition === 'openAbleTop') imageName = 'type-69';
                } else if (noOfPanels === '4') {
                    if (fixedPartition === 'noPartition') imageName = 'type-69';
                    else if (fixedPartition === 'doubleFixed') imageName = 'type-69';
                    else if (fixedPartition === 'fixedTop') imageName = 'type-69';
                    else if (fixedPartition === 'fixedBottom') imageName = 'type-69';
                    else if (fixedPartition === 'openAbleTopFxBtm') imageName = 'type-69';
                    else if (fixedPartition === 'openAbleTop') imageName = 'type-69';
                }
            }
        } else {
            // Handle sliding aluminium doors
            const selectedTypeKey = window.selectedSlidingAluDoorTypeKey || null;
            console.log(`🔄 updatePreview: selectedTypeKey from window: ${selectedTypeKey}`);
            
            // Map typeKey to preview image name (NEW method)
            const slidingAluDoorPreviewMap = {
                'type31': 'type-31', // 2 sliding panels AluDoor w/o fx (two track)
                'type32': 'type-32', // 2 sliding panels AluDoor single fx (two track)
                'type34': 'type-34', // 3 sliding panels tripple track AluDoor w/o fixed partition
                'type35': 'type-35', // 3 sliding panels tripple track AluDoor single fixed
                'type37': 'type-37', // 4 sliding panels AluDoor w/o fixed (two track)
                'type38': 'type-38', // 4 sliding panels AluDoor single fixed (two track)
                'type41': 'type-41', // 2 sliding panels AluDoor with awning top (two track)
                'type42': 'type-42', // 3 sliding panels AluDoor, awning tops with 500m heights. (Tripple track - no mosquito panel)
                'type43': 'type-43',  // 4 sliding panels AluDoor, awning top with 500m heights. (Two track - no mosquito panel)
                'type44': 'type-44', // 2 sliding panels AluDoor + mosquito panel & w/o fx (tripple track)
                'type45': 'type-45', // 2 sliding panels AluDoor + mosquito panel & single fx (tripple track)
                'type46': 'type-46', // 3 sliding panels AluDoor + magnetic mosquito mesh & w/o fx (Tripple track)
                'type47': 'type-47', // 3 sliding panels AluDoor single fx 500mm (Tripple track with magnetic mosquito  mesh)
                'type48': 'type-48', // 4 sliding panels + mosquito panel AluDoor w/o fixed (tripple track)
                'type49': 'type-49', // 4 sliding panels + mosquito panel AluDoor single fx 500mm (tripple track)
                'type50': 'type-50', // 2 sliding panels AluDoor awning top with 500m heights + mosquito panel (Tripple track)
                'type51': 'type-51', // 3 sliding panels AluDoor awning tops + magnetic mosquito mesh and 500m heights. (Tripple track)
                'type52': 'type-52',  // 4 sliding panels AluDoor awning top with 500m heights + mosquito mesh panel. (Tripple track)
            };
            
            // If we have a valid selectedTypeKey from the image selector, use it
            // NOTE: must test the alu-door map. `slidingPreviewMap` belongs to the
            // sliding-window branch above and is NOT in scope here - referencing it
            // threw a ReferenceError that aborted updatePreview on every door page.
            if (selectedTypeKey && slidingAluDoorPreviewMap[selectedTypeKey]) {
                imageName = slidingAluDoorPreviewMap[selectedTypeKey];
                console.log(`🔄 updatePreview: Using image selector mapping: ${selectedTypeKey} -> ${imageName}`);
            }
        }
        
        const imgElement = document.getElementById('img-type');
        const typeCodeElement = document.getElementById('type-code');
        
        if (imgElement) {
            // Preview art is grouped per product family, so resolve the folder
            // from the image name rather than from the page being viewed.
            const previewFolder = getPreviewFolder(imageName);
            imgElement.src = `img/previewLabels/${previewFolder}${imageName}.png`;
            console.log(`Preview image updated to: img/previewLabels/${previewFolder}${imageName}.png`);
        }
        if (typeCodeElement) {
            // Show the selected type's descriptor as a dash list. The selector tiles
            // now carry images only, so this replaces the old "#type-32" code.
            const typeLabel = window.getSelectedTypeLabel ? window.getSelectedTypeLabel() : null;
            const descriptorParts = (typeLabel && window.describeTypeLabel)
                ? window.describeTypeLabel(typeLabel)
                : [];
            
            typeCodeElement.innerHTML = descriptorParts.length
                ? descriptorParts.map(part => `- ${part}`).join('<br>')
                : `#${imageName}`;
        }
    }

    function updateProfileConfig() {
        console.log('Profile color changed');
        const profileColour = document.getElementById('profileColour')?.value;
        console.log('Selected profile color:', profileColour);
    }

    function updateCalculationObject() {
        const currentPage = getCurrentPageType();
        
        if (currentPage === 'casement') {
            const selectedImage = document.querySelector('.image-option.selected');
            const casementType = selectedImage ? selectedImage.dataset.type : 'c-type1';
            
            const calculationObject = {
                casementType: casementType,
                profileColour: document.getElementById('profileColour')?.value || 'white',
                glassType: document.getElementById('glassType')?.value || 'clear',
                glassThickness: document.getElementById('glassThickness')?.value || '4mm'
            };
            
            console.log('Casement calculation object:', calculationObject);
            window.calculationData = calculationObject;
        }
    }

    async function addToCart() {
        console.log('Add to cart clicked');
        
        if (!window.lastCalculation || !window.lastCalculation.cost) {
            alert('Please calculate cost first before adding to cart');
            return;
        }
        
        try {
            const success = await cartManager.addToCart(window.lastCalculation);
            
            if (success) {
                alert('Item added to cart!');
            } else {
                alert('Failed to add item to cart. Please try again.');
            }
        } catch (error) {
            console.error('Error adding to cart:', error);
            alert('Error adding to cart. Please try again.');
        }
    }

    async function testBackendConnection() {
        try {
            console.log('🔄 Testing backend connection...');
            const response = await fetch(`${HEROKU_BACKEND_URL}/api/health`);
            const data = await response.json();
            console.log('✅ Backend connection successful:', data);
        } catch (error) {
            console.error('❌ Backend connection failed:', error);
        }
    }

    function getCurrentPageType() {
        const path = window.location.pathname.toLowerCase();
        const filename = path.split('/').pop().toLowerCase();
        
        console.log('📄 Detected page:', filename);
        
        const pageMap = {
            'top-hung-windows.html': 'topHung',
            'aluminium-sliding-windows.html': 'sliding',
            'aluminium-sliding-doors.html': 'slidingAluDoors',
            'curtain-walling-facades.html': 'facades',
            'office-partitions.html': 'partitions',
            'glass-types.html': 'glass',
            'index.html': 'sliding',
            'aluminium-casement-windows.html': 'casement',
            'window-blinds.html': 'blinds',
            'steel-sliding-windows.html': 'steelSlidingWindows',
            'steel-sliding-doors.html': 'steelSlidingDoors',
            'aluminium-doors.html': 'bathroomDoors'
        };
        
        if (pageMap[filename]) {
            return pageMap[filename];
        }
        
        return 'sliding';
    }

    // Make sure these functions are available globally
    window.toggleMenu = function() {
        const menu = document.querySelector('.menu');
        if (menu) {
            menu.classList.toggle('active');
        }
    };
    
    window.updatePreview = updatePreview;
    window.updateProfileConfig = updateProfileConfig;
    window.validateTopHungDimensions = validateTopHungDimensions;
    window.validateVentDimensions = validateVentDimensions;
    
    console.log('app.js loaded successfully');
});