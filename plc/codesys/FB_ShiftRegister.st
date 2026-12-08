(* =====================================================================
   AutoLine 360 - OLF-4 - FB_ShiftRegister
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Mirrors: VirtualController.shiftRegister() in controller.ts

   On xShift (index complete): every group moves one station downstream
   and group 0 is loaded from the four infeed presence sensors. The
   discharge group must already be empty (PRG_Main moves its bottles to
   the outfeed / reject pending lists before the index starts).
   xClear empties the register (line clearance confirmed).
   ===================================================================== *)
FUNCTION_BLOCK FB_ShiftRegister
VAR_INPUT
    xShift      : BOOL;                   (* pulse *)
    xClear      : BOOL;                   (* pulse *)
    axPresent   : ARRAY[1..4] OF BOOL;
END_VAR
VAR_IN_OUT
    astReg      : ARRAY[0..6, 1..4] OF ST_BottleRecord;
    udiNextId   : UDINT;
END_VAR
VAR_OUTPUT
    usiLoaded   : USINT;                  (* bottles taken in by the last shift *)
    uiCount     : UINT;                   (* occupied slots *)
END_VAR
VAR
    g           : INT;
    h           : INT;
    stEmpty     : ST_BottleRecord;
END_VAR

IF xClear THEN
    FOR g := 0 TO 6 DO
        FOR h := 1 TO 4 DO astReg[g, h] := stEmpty; END_FOR;
    END_FOR;
END_IF;

IF xShift THEN
    FOR g := 6 TO 1 BY -1 DO
        FOR h := 1 TO 4 DO astReg[g, h] := astReg[g - 1, h]; END_FOR;
    END_FOR;
    usiLoaded := 0;
    FOR h := 1 TO 4 DO
        astReg[0, h] := stEmpty;
        IF axPresent[h] THEN
            astReg[0, h].xOccupied := TRUE;
            astReg[0, h].udiId := udiNextId;
            astReg[0, h].usiHead := INT_TO_USINT(h);
            udiNextId := udiNextId + 1;
            usiLoaded := usiLoaded + 1;
        END_IF;
    END_FOR;
END_IF;

uiCount := 0;
FOR g := 0 TO 6 DO
    FOR h := 1 TO 4 DO
        IF astReg[g, h].xOccupied THEN uiCount := uiCount + 1; END_IF;
    END_FOR;
END_FOR;
END_FUNCTION_BLOCK
